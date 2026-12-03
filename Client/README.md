# PRESTAR Frontend

React + TypeScript + Vite frontend client for the PRESTAR university library management system. The client connects directly to the live Express/PostgreSQL API via `apiClient` (`withCredentials: true`).

## Prerequisites

- Node.js (v18+)
- Running PRESTAR backend server (defaulting to port 5000)

## Environment Configuration

Create a `.env` file in `Client/` (or copy from `.env.example`):

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the development server:
   ```bash
   npm run dev
   ```
   The client will run locally at `http://localhost:5173`.

3. Run tests and type checks:
   ```bash
   npx vitest run
   npx tsc --noEmit
   npm run build
   ```

## Accounts

No pre-seeded demo accounts are shipped in setup documentation. New student accounts can be registered through the signup flow (`/signup`) with email verification. Administrative and librarian accounts are managed by system administrators.