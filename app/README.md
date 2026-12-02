# Commencely

Career discovery and job search for Northwest Arkansas business graduates.

Live website: https://commencely.eca006.chatgpt.site
Repository: https://github.com/eca006/Commencely

The `app/` directory in the GitHub repository contains the current Site source. Previous repository snapshots omitted the live account and hosting code. Hosting uses the source repository managed by Sites. The GitHub deployment record identifies the exact Sites source commit copied into this repository.

## Run locally

Use Node.js 24 or later. From this directory:

1. Run `npm ci`.
2. Copy `.env.example` to `.env` and add your own job-source credentials.
3. Run `npm start` and open http://localhost:3000.
4. Run `npm test` for the automated checks.

Never commit `.env`, account databases, uploads, or credentials. Local account data stays in the ignored `.account-data` directory.

## Behavior

- Jobs cover the ten Walton business majors and related functions. Search checks Adzuna and supported direct employer feeds, with pagination and deduplication. Provider limits and partial descriptions mean results are not an exhaustive inventory of every vacancy.
- Experience filters keep the existing early-career levels. A zero-experience match requires explicit zero-inclusive wording. Higher mandatory requirements take precedence over lower specialist requirements.
- Guests can use career, budget, and résumé tools. Drafts survive refresh and navigation in the same tab. A fresh tab starts a separate visit. Guests cannot save jobs.
- Accounts use email or phone number and password, with no authenticator step. Sessions expire after seven days. Password reset is unavailable until a verified recovery service is connected. No email delivery service or support inbox is configured. Historical two-factor migration columns remain for database compatibility; they are not used to require a second factor.
- Account drafts are stored on the current device under an account-specific key. Original résumé files use IndexedDB. They are not a shared public résumé collection.
- Résumé tools accept text, PDF, and DOCX files up to 5 MB, preserve originals, and offer editable layouts and PDF/Word/text exports.

## Hosting and checks

`.openai/hosting.json` preserves the existing Site identity and database binding. `node sites/build.mjs` creates the Worker output. Use the Sites source workflow to test, commit, package and publish this output.

Tests cover experience parsing, job normalization and relevance, résumé parsing and export, guest retention and account isolation, password-only registration and sign-in, existing-account compatibility, session expiry/sign-out, login throttling, and disabled legacy verification/recovery endpoints. Browser verification covers guest upload-to-editor handoff and refresh retention. Real-device and screen-reader testing remain separate checks.
