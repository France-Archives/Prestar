# PRESTAR

Library-management system for university libraries, featuring a modern frontend interface and PostgreSQL backend services.

## Local Development

### 1. Server (Backend)

Run the backend from `Server/`:

```bash
cd Server
npm install
npm run dev
```

The Express API server starts by default on port `5000` (or the port specified in `Server/.env`).

#### Server Environment Setup
Add required environment variables to `Server/.env` (see `Server/.env.example` for full reference):
```env
PORT=5000
DATABASE_URL=postgres://user:password@localhost:5432/prestar
JWT_SECRET=your_32_plus_character_jwt_secret_here
JWT_EXPIRES_IN=6h
FRONTEND_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

# Gmail API (OAuth2)
GMAIL_CLIENT_ID=your_client_id.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=your_client_secret
GMAIL_REFRESH_TOKEN=your_refresh_token
GMAIL_USER=your_verified_gmail@gmail.com

# OTP Security
OTP_SECRET=random_32_or_64_character_hex_secret
OTP_DAILY_CAP=400
```

#### Running Backend Tests
Run the test suite using Node's built-in test runner:
```bash
cd Server
node --test tests/otpVerification.test.js
```

---

### 2. Client (Frontend)

Run the client from `Client/`:

```bash
cd Client
npm install
npm run dev
```

The Client connects directly to the live backend API using `apiClient` (`withCredentials: true`).

#### Client Environment Setup
Configure the environment in `Client/.env`:
```env
VITE_API_BASE_URL=http://localhost:5000/api
```

#### Client Verification & Build
```bash
cd Client
npx vitest run
npx tsc --noEmit
npm run build
```

---

## Accounts

No pre-seeded demo accounts exist in setup documentation. User accounts are created and authenticated through the live API:
- Students register via `/signup` and verify their email via OTP.
- Librarians and administrators are provisioned and managed by existing system administrators through the admin interface.

---

## Backend Services & Features

### Signup Proof Upload API
Create an account with `POST /api/auth/signup` using JSON signup fields. If the submitted details require manual verification, the API returns `202` with `proof_required: true`, a `reference_no`, a short-lived `proof_upload_token` (valid for 30 minutes), and a `proof_upload_url`. The frontend retains the token securely for the upload.

Upload the enrollment photo to the returned URL with `multipart/form-data`: use `proof` as the file field and send `Authorization: Bearer <proof_upload_token>`. JPEG, PNG, and WebP images are accepted up to 5 MB. The token is bound to that signup and can attach only one proof image.

Proof bytes are stored in PostgreSQL in the `signups.proof_image` `BYTEA` column, with the validated media type in `signups.proof_mime_type`.

### Email OTP Verification System
A standalone email verification system using PostgreSQL and Gmail API OAuth2.

#### Endpoints
1. `POST /api/otp/request`
   - **Body**: `{ "email": "user@example.com" }`
   - **Response**: `{ "message": "If the email is valid, a code has been sent." }` (Generic 200 to prevent user enumeration)
   - **Protections**:
     - Per-IP rate limiting: 20 requests per 15 minutes
     - Per-email cooldown: 60 seconds enforced atomically
     - Per-email cap: 5 requests per hour
     - Global daily send cap (configurable via `OTP_DAILY_CAP`, default 400)
     - OTP is never logged or exposed in responses

2. `POST /api/otp/verify`
   - **Body**: `{ "email": "user@example.com", "code": "123456" }`
   - **Response**: `{ "message": "Email verified successfully.", "verified": true }`
   - **Protections**:
     - Strict 6-digit regex format validation before database lookup
     - Constant-time HMAC-SHA256 comparison (`crypto.timingSafeEqual`)
     - Atomic attempt increment with lockout after 5 failed attempts (deletes row)
     - Single-use deletion on verification success
     - Updates `users.email_verified = true`
