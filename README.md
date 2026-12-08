# PRESTAR

Library system for a university library. Students borrow, reserve and renew books; librarians run the desk, the catalog and the shelves; administrators manage accounts, roles, terms, settings and reports.

- `Server/`: Express 5, Sequelize and PostgreSQL (ES modules, tests with `node --test`). Endpoint list: [`Server/API_REFERENCE.md`](Server/API_REFERENCE.md).
- `Client/`: React, TypeScript and Vite (tests with Vitest, lint with oxlint). See [`Client/README.md`](Client/README.md).

## What it does

- **Signup.** Students sign up with a `@wmsu.edu.ph` email and confirm a 6-digit code sent by email. Staff accounts are created by an administrator.
- **COR verification.** To borrow, a student uploads a photo of their certificate of registration (COR) for the Active academic term, and staff approve or reject it.
- **Borrowing.** A request that passes every check is approved at once and a copy is held for pickup. Staff hand the book over at the desk and receive it back. Unclaimed pickups expire and the copy goes to the next student waiting.
- **Reservations.** When no copy is free, students join a first-come queue for the title.
- **Renewals, fines and lost books.** Students renew within the renewal limit. Staff record cash payments; waiving needs a separate permission. A lost book costs its price, or a default amount.
- **Suspensions.** Administrators can suspend a student, with or without an end date. A suspended student cannot borrow, reserve or renew.
- **Catalog.** Staff with catalog rights add and edit books, add copies, withdraw copies, archive books and manage categories and authors.
- **Roles and permissions.** Access is controlled by 14 permissions grouped into roles stored in the database. Defaults: Student, Librarian – Circulation, Librarian – Everything, Administrator. Administrators can create their own roles. Details in the [API reference](Server/API_REFERENCE.md#access-control).
- **Settings.** Administrators change the borrowing limits (active commitments, same-title limit, pickup and reservation hold days, overdue grace days, renewal limit, lost-book fine) without a restart.
- **Housekeeping.** The server runs a job at start-up and every 15 minutes that expires unclaimed pickups, expires out-of-date CORs, sends due-soon and overdue notices and ends finished suspensions.

## Requirements

- Node.js 20.19 or newer (Vite 7 needs it)
- PostgreSQL 14 or newer

## Server setup

```bash
cd Server
cp .env.example .env   # then fill it in
npm install
npm run dev            # or: npm start
```

The API listens on `PORT` (default 3000).

### Environment variables (`Server/.env`)

| Variable | Required | Meaning |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Yes (port defaults to 5432) | PostgreSQL connection |
| `DB_SSL` | No | `true` for a hosted database that needs SSL |
| `JWT_SECRET` | Yes | Random string of at least 32 characters |
| `OTP_SECRET` | Yes | Random string of at least 32 characters, used to hash email codes |
| `OTP_DAILY_CAP` | No | Most verification emails sent per day (default 400) |
| `NODE_ENV` | No | `production` makes the session cookie `Secure` and requires real email delivery. Outside production, a failed email send is logged instead of failing the request. `npm test` sets `test`. |
| `PORT` | No | API port (default 3000) |
| `LIBRARY_TZ` | No | IANA time zone of the library (default `Asia/Manila`). Every "today" decision (due dates, overdue and its grace period, renewals, suspensions, COR validity, due-soon/overdue notices, report day boundaries) uses the calendar day in this zone, and each database session is set to it, so `CURRENT_DATE` agrees. |
| `FRONTEND_ORIGINS` | No | Comma-separated origins allowed by CORS (default `http://localhost:5173,http://127.0.0.1:5173`) |
| `TRUST_PROXY` | No | Number of reverse proxies in front of the API (default `1`), or an Express "trust proxy" value. Set `0` when clients reach the API directly, so they cannot fake their IP with `X-Forwarded-For` and dodge the rate limits. |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_USER` | For email and file storage | Gmail API (OAuth2) credentials and the sender address, used for signup codes, password reset and notices. The same account's Google Drive stores COR photos and book covers, so the refresh token needs the `gmail.send` and `drive.file` scopes. |
| `SERVER_PUBLIC_URL` | No | Public base URL of the API (for example `https://api.example.com`), used in book cover links when the website and the API are on different origins |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_BUCKET` | Migration only | Old cover storage. Only read by the one-time `npm run migrate:drive`; remove after it. Bucket defaults to `book-covers`. |
| `MAX_ACTIVE_BORROWS`, `MAX_COPIES_PER_BOOK`, `PICKUP_WINDOW_DAYS`, `RESERVATION_HOLD_DAYS`, `OVERDUE_GRACE_DAYS`, `RENEWAL_LIMIT`, `LOST_BOOK_FINE_DEFAULT`, `DAMAGE_FINE_MINOR`, `DAMAGE_FINE_MAJOR`, `MAX_REQUEST_DAYS`, `DEFAULT_LOAN_DAYS` | No | Default borrowing limits. Values saved by an administrator in Settings take precedence. |
| `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, `APP_PUBLIC_URL` | For online payment | Xendit secret API key (empty = cash only), the webhook verification token, and the public https address of the website (used for the return links) |
| `ONLINE_FEE_PERCENT`, `ONLINE_FEE_FIXED` | No | Default online payment fee (3 % + ₱10). Values saved by an administrator in Settings take precedence. |

### Online payments (Xendit)

Students can pay a fine with GCash, Maya or card on Xendit's hosted page (Payment Sessions API). Cash at the desk works as before.

- Use a test key (`xnd_development_...`) while testing. `npm run xendit:check` creates and cancels a ₱20 test checkout to confirm the key works.
- In the Xendit dashboard (Settings > Webhooks) set the verification token as `XENDIT_WEBHOOK_TOKEN` and add `<api>/api/payments/xendit/webhook` for the events `payment_session.completed` and `payment_session.expired`.
- The student pays the fine plus a fee: `fine x ONLINE_FEE_PERCENT / 100 + ONLINE_FEE_FIXED`, rounded to the centavo.
- Every payment is confirmed by asking Xendit for the session, never from the webhook body alone. Without a public webhook URL (local development) a payment still confirms when the student opens the fines page.
- Staff recording cash or waiving a fine closes the student's open online checkout first. If Xendit cannot be reached, they are asked to try again.
- Refunds are not done by Prestar: after an admin voids an online payment, refund the student in the Xendit dashboard.
- Apply `Server/migrations/20261216_online_payments.sql` (see below) before turning this on.

### Files on Google Drive

COR photos, book covers and profile photos are stored in the email account's Google Drive, in `Prestar/COR`, `Prestar/Covers` and `Prestar/Avatars` (created automatically). The files stay private; the server serves them. Profile photos are shown only to signed-in users (`GET /api/auth/avatar/:userId`).

- `npm run drive:check` uploads, reads and deletes a test file to confirm Drive works.
- While the Google app is in Testing mode, the refresh token expires every 7 days. Uploads then fail with a "File storage is unavailable" message. Get a new token in the OAuth Playground, update `GMAIL_REFRESH_TOKEN`, restart the server and run `npm run drive:check`.
- Moving old files (once):
  1. Back up the database, `Server/storage/cor` and the Supabase bucket.
  2. `npm run migrate:drive:dry` shows what would move. It changes nothing.
  3. `npm run migrate:drive` moves the files. Old copies are deleted only after the database points to Drive. It is safe to run again.
  4. Remove the `SUPABASE_*` variables.

### Database migrations

`npm run migrate` (in `Server/`) applies the files in `Server/migrations/` that have not run yet, in file-name order, and records each one in the `schema_migrations` table. Back up the database first. It uses `DATABASE_URL` if set, otherwise `DB_*` from `Server/.env`.

- **Fresh database:** `npm run migrate` builds everything: the base schema (`20261001_base_schema.sql`) and every later file, except `20261007` and `20261008`, which change tables the base schema no longer has.
- **Existing database with no history yet** (set up before this command existed): the command refuses to guess. If the database already has every migration, run `npm run migrate -- --baseline` once to record them; otherwise apply the missing files by hand first.
- After that, run `npm run migrate` whenever a new file is added.

### First administrator

```bash
cd Server
npm run create-admin -- <email> <password> <firstName> <lastName> <employeeNumber>
npm run create-librarian -- <email> <password> <firstName> <lastName> <employeeNumber>
```

The password (at least 8 characters) is required; the other arguments are optional (the email defaults to `admin@prestar.edu`). Running it again for an existing staff email updates that account; a student's email is refused.

## Client setup

```bash
cd Client
npm install
npm run dev
```

The client runs at `http://localhost:5173`. By default it calls `/api`, and the Vite dev server forwards `/api` to `http://localhost:3000`. To call another API, set `VITE_API_BASE_URL` in `Client/.env.local`.

## Tests

### Server

The server tests use a separate PostgreSQL database. They never run against your real data: the test runner refuses any database whose name does not end in `_test`, and so does `npm run test:db`.

```bash
cd Server
npm run test:db   # drops and recreates the test database, then applies the migrations
npm test          # runs every test in tests/
```

- The test database is `TEST_DB_NAME` if set (it must end in `_test`), otherwise `prestar_test`, for both `npm run test:db` and `npm test`. It uses the same `DB_HOST`, `DB_USER` and `DB_PASSWORD` as the app.
- `npm run test:db` builds the database the way a fresh install does: the base schema plus every later migration, without `20261007` and `20261008`. Run it again after adding a migration.
- `npm test` sets `NODE_ENV=test` and clears `GMAIL_REFRESH_TOKEN`, so no email is sent.
- `npm run clean:test-data` (or `clean:test-data:dry` to preview) removes leftover test rows; it refuses to run unless `DB_NAME` ends in `_test`.

### Client

```bash
cd Client
npx tsc -b
npm run lint
npx vitest run
npm run build
```

## Deployment (Render + Vercel)

The server and PostgreSQL run on Render; the client runs on Vercel. Vercel forwards `/api/*` to Render (`Client/vercel.json`), so the browser sees one site: the login cookie stays first-party and no CORS setup is needed.

1. **Render database:** create a PostgreSQL instance. From your computer, run `DATABASE_URL="<External Database URL>" DB_SSL=true npm run migrate` in `Server/`, then `npm run create-admin` against the same database.
2. **Render web service:** root directory `Server`, build `npm ci`, start `npm start`. Environment: everything in `Server/.env.example`, with `NODE_ENV=production`, `DB_*` from the Render database (Internal), `DB_SSL=true`, `TRUST_PROXY=2` (Vercel, then Render's proxy), `FRONTEND_ORIGINS`, `APP_PUBLIC_URL` and `SERVER_PUBLIC_URL` set to the Vercel address (`https://...`).
3. **Vercel:** root directory `Client`, framework Vite. Leave `VITE_API_BASE_URL` unset. Put the Render service address in `Client/vercel.json` in place of `YOUR-RENDER-SERVICE`.
4. **Xendit:** in the dashboard, set the payment-session webhook URL to `https://<vercel address>/api/payments/xendit/webhook` and the callback token to `XENDIT_WEBHOOK_TOKEN`.
5. Both hosts redeploy on every push to the connected branch. Database changes are not automatic: run `npm run migrate` against the Render database after adding a migration.
