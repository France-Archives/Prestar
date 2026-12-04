# PRESTAR client

React, TypeScript and Vite front end for PRESTAR. It talks to the API in `../Server` with the session cookie (`withCredentials: true`).

## Requirements

- Node.js 20.19 or newer
- The PRESTAR server running (default port 3000)

## Run

```bash
npm install
npm run dev
```

The app runs at `http://localhost:5173`. By default it calls `/api`, and the Vite dev server forwards `/api` to `http://localhost:3000`. To call another API, put `VITE_API_BASE_URL` in `.env.local` (see `.env.example`). Only `VITE_` values reach the browser, so never put secrets there.

## Checks

```bash
npx tsc -b        # type check
npm run lint      # oxlint
npx vitest run    # tests
npm run build     # production build in dist/
```

## Structure

- `src/app/`: router, route guards and navigation. Each page and each area layout (public, student, staff, admin) is lazy-loaded, so every area ships in its own chunk.
- `src/features/<area>/pages/`: pages for the public site, auth, student, librarian and admin areas.
- `src/components/`, `src/layouts/`, `src/context/`, `src/services/`: shared UI, layouts, app state and API calls.

What a user can see follows the permissions returned by `GET /api/auth/me`. The client only hides what a user cannot use; the server checks every request again.

## Accounts

Students sign up at `/signup` and confirm their email with a code. Librarian and administrator accounts are created by an administrator (or with `npm run create-admin` in `../Server`).
