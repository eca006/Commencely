import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

const lifetime = 7 * 86400;
const passwordIterations = 600_000;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const random = length => hex(crypto.getRandomValues(new Uint8Array(length)));
const digest = async token => hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));

async function passwordHash(password, salt) {
  const passwordBytes = encoder.encode(password);
  const saltBytes = encoder.encode(salt);
  const key = await crypto.subtle.importKey('raw', passwordBytes, 'PBKDF2', false, ['deriveBits']);
  try {
    return hex(await crypto.subtle.deriveBits({
      name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: passwordIterations
    }, key, 256));
  } catch (error) {
    if (error.name !== 'NotSupportedError') throw error;
    // Some hosted Workers cap native PBKDF2. Preserve the stored hash format.
    return hex(pbkdf2(sha256, passwordBytes, saltBytes, { c: passwordIterations, dkLen: 32 }));
  }
}

function equalHash(first, second) {
  let difference = first.length ^ second.length;
  for (let index = 0; index < first.length; index++) difference |= first.charCodeAt(index) ^ second.charCodeAt(index);
  return difference === 0;
}

function identifier(value) {
  if (typeof value !== 'string' || value.length > 254) return null;
  const input = value.trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input)) return input;
  if (!/^\+?[\d().\s-]+$/.test(input)) return null;
  const digits = input.replace(/\D/g, '');
  if (!input.startsWith('+') && digits.length === 10) return '+1' + digits;
  if (!input.startsWith('+') && /^1\d{10}$/.test(digits)) return '+' + digits;
  return input.startsWith('+') && /^\d{8,15}$/.test(digits) ? '+' + digits : null;
}

export async function accountRoute(request, url, db, json, derive = passwordHash) {
  const action = url.pathname.split('/').at(-1);
  const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)commencely_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const now = Math.floor(Date.now() / 1000);
  if (action === 'session' && request.method === 'GET') {
    const id = token && await db.prepare('SELECT account FROM sessions WHERE token = ? AND expires > ?').bind(await digest(token), now).first('account');
    return json(200, { id: id || null });
  }
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  if (request.headers.get('Origin') !== url.origin || request.headers.get('Content-Type') !== 'application/json') {
    return json(403, { error: 'Open Commencely to continue.' });
  }
  const cookie = 'Path=/; HttpOnly; SameSite=Strict' + (url.protocol === 'https:' ? '; Secure' : '');
  if (action === 'sign-out') {
    if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(await digest(token)).run();
    return json(200, {}, 'commencely_session=; Max-Age=0; ' + cookie);
  }
  const signup = action === 'sign-up';
  if (action === 'recover') return json(501, { error: 'Password reset is not available. Email recovery has not been connected.' });
  if (!signup && action !== 'sign-in') return json(404, { error: 'Page not found.' });
  let data;
  try {
    const body = await request.text();
    if (body.length > 4096) return json(413, { error: 'Request is too large.' });
    data = JSON.parse(body);
  } catch {
    return json(400, { error: 'Invalid request.' });
  }

  const login = identifier(data?.login);
  const password = data?.password;
  if (!login || typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return json(400, { error: 'Enter a valid email or phone number and a password of 8–128 characters.' });
  }
  if (signup && password !== data.confirmation) return json(400, { error: 'Passwords don’t match.' });
  const account = await db.prepare('SELECT id, salt, hash FROM accounts WHERE login = ?').bind(login).first();
  if (signup && account) return alreadyRegistered(json);
  if (!signup && account) {
    const window = Math.floor(now / 300);
    const allowed = await db.prepare(
      'UPDATE accounts SET verification_count = CASE WHEN verification_window = ? THEN verification_count + 1 ELSE 1 END, verification_window = ? WHERE id = ? AND (verification_window <> ? OR verification_count < 10)'
    ).bind(window, window, account.id, window).run();
    if (!allowed.meta.changes) return json(429, { error: 'Too many sign-in attempts. Wait a few minutes and try again.' });
  }
  const salt = account?.salt ?? random(16);
  const hash = await derive(password, salt);
  if (!signup && (!account || !equalHash(hash, account.hash))) {
    return json(401, { error: 'Email, phone number, or password is incorrect.' });
  }

  const accountId = account?.id ?? random(16);
  if (signup) {
    const created = await db.prepare(
      'INSERT INTO accounts (id, login, salt, hash) VALUES (?, ?, ?, ?) ON CONFLICT(login) DO NOTHING'
    ).bind(accountId, login, salt, hash).run();
    if (!created.meta.changes) return alreadyRegistered(json);
  }
  const session = random(32);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires <= ? OR token = ?').bind(now, token ? await digest(token) : ''),
    db.prepare('INSERT INTO sessions (token, account, expires) VALUES (?, ?, ?)')
      .bind(await digest(session), accountId, now + lifetime)
  ]);
  return json(signup ? 201 : 200, { id: accountId },
    'commencely_session=' + session + '; Max-Age=' + lifetime + '; ' + cookie);
}

function alreadyRegistered(json) {
  return json(409, { error: 'An account already uses that email or phone number.' });
}
