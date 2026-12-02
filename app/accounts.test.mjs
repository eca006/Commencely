import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { accountRoute } from './sites/accounts.mjs';

function fixture() {
 const sqlite=new DatabaseSync(':memory:');
 for(const name of ['0000_accounts','0001_two_factor']) sqlite.exec(readFileSync(new URL('./drizzle/'+name+'.sql',import.meta.url),'utf8'));
 const db={prepare(sql){return {bind(...params){const q=sqlite.prepare(sql);return {
 first(column){const row=q.get(...params);return column?row?.[column]:row;},
 run(){return {meta:q.run(...params)};}
 };}};},batch(statements){return statements.map(s=>s.run());}};
 async function call(action,data,cookie,origin='https://example.test'){
 const url=new URL('https://example.test/api/account/'+action);
 const headers={Origin:origin,'Content-Type':'application/json'};
 if(cookie) headers.Cookie=cookie;
 return accountRoute(new Request(url,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined}),url,db,
 (status,body,setCookie)=>({status,body,setCookie}),async password=>password);
 }
 return {sqlite,call};
}
const credentials={login:'qa@example.test',password:'test-password',confirmation:'test-password'};

test('password-only registration, login, session rotation, logout and expiry',async()=>{
 const {sqlite,call}=fixture();
 const signup=await call('sign-up',credentials);
 assert.equal(signup.status,201);assert.ok(signup.body.id);
 for(const key of ['challenge','setupKey','recoveryCodes']) assert.equal(signup.body[key],undefined);
 assert.match(signup.setCookie,/HttpOnly; SameSite=Strict; Secure/);
 const cookie=signup.setCookie.split(';')[0];
 assert.equal((await call('session',null,cookie)).body.id,signup.body.id);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM account_challenges').get().n,0);
 assert.equal((await call('sign-up',credentials)).status,409);
 assert.equal((await call('sign-in',{...credentials,password:'incorrect-password'})).status,401);
 assert.equal((await call('sign-in',{...credentials,login:'missing@example.test'})).status,401);
 const login=await call('sign-in',credentials,cookie);assert.equal(login.status,200);
 assert.equal(login.body.id,signup.body.id);
 assert.equal((await call('session',null,cookie)).body.id,null);
 const next=login.setCookie.split(';')[0];
 assert.equal((await call('session',null,next)).body.id,signup.body.id);
 assert.equal((await call('sign-out',{},next)).status,200);
 assert.equal((await call('session',null,next)).body.id,null);
 const again=await call('sign-in',credentials);
 sqlite.prepare('UPDATE sessions SET expires=0').run();
 assert.equal((await call('session',null,again.setCookie.split(';')[0])).body.id,null);
});

test('existing enrolled and unenrolled accounts keep identity and password',async()=>{
 const {sqlite,call}=fixture();
 for(const [id,secret] of [['enrolled','old-secret'],['legacy',null]]){
 sqlite.prepare('INSERT INTO accounts (id,login,salt,hash,totp_secret) VALUES (?,?,?,?,?)').run(id,id+'@example.test','original-salt','existing-password',secret);
 const login=await call('sign-in',{login:id+'@example.test',password:'existing-password'});
 assert.equal(login.status,200);assert.equal(login.body.id,id);assert.equal(login.body.challenge,undefined);
 assert.equal((await call('session',null,login.setCookie.split(';')[0])).body.id,id);
 assert.equal(sqlite.prepare('SELECT hash FROM accounts WHERE id=?').get(id).hash,'existing-password');
 }
});

test('old verification and recovery endpoints cannot bypass passwords',async()=>{
 const {sqlite,call}=fixture();
 assert.equal((await call('verify',{challenge:'a'.repeat(64),code:'123456'})).status,404);
 const recovery=await call('recover',{login:credentials.login,password:'replacement-password'});
 assert.equal(recovery.status,501);assert.match(recovery.body.error,/not available/);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM accounts').get().n,0);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0);
});

test('password validation, origin protection and login throttling',async()=>{
 const {call}=fixture();
 assert.equal((await call('sign-up',{...credentials,confirmation:'different'})).status,400);
 assert.equal((await call('sign-up',{...credentials,password:'short',confirmation:'short'})).status,400);
 assert.equal((await call('sign-up',credentials,null,'https://untrusted.test')).status,403);
 await call('sign-up',credentials);
 for(let i=0;i<10;i++) assert.equal((await call('sign-in',{...credentials,password:'incorrect-password'})).status,401);
 assert.equal((await call('sign-in',credentials)).status,429);
});
