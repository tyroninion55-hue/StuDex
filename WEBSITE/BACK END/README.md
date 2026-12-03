# Studex backend

A small Node server that gives Studex real accounts, data saved on the server (so it follows you between phone and computer), and optional automatic SMS reminders. It also hosts the website, which fixes the "Google sign-in needs a web address" limit.

**Needs:** Node.js 22.13 or newer (check with `node -v`). **No `npm install`**: there are no dependencies.

## Run it on your computer
1. Open this folder in a terminal (on Windows: click the folder's address bar, type `cmd`, press Enter).
2. Run: `node server.js`
3. Open http://localhost:3000, create an account, and use Studex as before.

Your data is saved in `studex.db` (created on first run). Back that file up.
A harmless "SQLite is an experimental feature" warning on start is normal.

## What it does
- **Accounts:** passwords hashed with scrypt; login uses a random session token in an HttpOnly cookie (30 days); login attempts are rate limited.
- **Data sync:** your workspace saves to the server shortly after each change and refreshes when you return to the tab. If two devices edit at once, the newer save wins and the other device loads it.
- **Security:** same-origin only, CSRF checks, security headers, 1 MB request cap.
- **Password reset (no email yet):** `node server.js reset-password you@example.com NewPassword123`
- **API:** `POST /api/signup` `/login` `/logout` `/password`, `GET /api/me` `/data`, `PUT /api/data`, `DELETE /api/account`, `POST /api/sms/test`

## Put it online
The server must run all the time. Any host that runs Node 22 works (Railway, Render, Fly.io, a VPS). On the host:
- set `NODE_ENV=production`
- keep `studex.db` on a **persistent disk** (set `DB_FILE` to its path), or your data is wiped on every deploy
- serve it over **https** (these hosts do this for you)

## Optional: automatic SMS reminders (Twilio)
1. Create a Twilio account and get a sending number (or Messaging Service).
2. Copy `.env.example` to `.env`, fill in `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` (or `TWILIO_MESSAGING_SERVICE_SID`), then restart. The console should say `SMS reminders: on`.
3. In Studex open **Send schedule**, enter your phone in international format (`+639171234567`) and tick **Also text me automatically**.

Trial Twilio accounts can only text numbers you've verified. Each user is capped at 10 automatic texts per day (`SMS_DAILY_CAP`). Phone numbers aren't verified by a code, so add phone verification before opening sign-ups to the public.
