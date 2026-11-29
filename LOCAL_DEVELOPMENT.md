# Campus Care — local development and final verification

This guide applies to the existing React/Vite + Express + MongoDB project. It does not replace or rebuild existing features.

## 1. Requirements

- Node.js **22.22.2 or newer in the Node 22 line** (or a currently supported Node 24 release). The frontend test dependencies in this lockfile require a newer Node 22 patch than 22.16.0.
- npm bundled with Node.js.
- MongoDB running locally or a dedicated throw-away MongoDB database for tests.
- Redis is optional for local single-instance development; it is required for shared rate limits across multiple API instances.

## 2. Install dependencies

From the project root in PowerShell:

```powershell
npm ci
cd backend
npm ci
Copy-Item .env.example .env
```

Set `JWT_SECRET` to a random value of at least 32 characters. Set `MONGODB_URI` to your local MongoDB or Atlas database. Do not use a production database for tests. Configure Gmail SMTP when testing real email delivery. Twilio credentials are only needed to test SMS complaint notifications; registration does not use them.

## 3. Start the backend

In a terminal at `backend`:

```powershell
npm run dev
```

The API listens on port 5000 by default. Check `http://localhost:5000/api/health` and `http://localhost:5000/api/ready`.

## 4. Start the frontend

In a second terminal at the project root:

```powershell
npm run dev
```

Vite normally uses `http://localhost:5173`. If that port is occupied, Vite may choose `http://localhost:5174`. Both local origins are now allowed by the development example configuration. For deployment, set `CLIENT_URL` to the exact frontend origin(s); do not use a wildcard.

The frontend API base is configured by root `.env` using `VITE_API_URL=http://localhost:5000/api`.

## 5. Verify the code

From the root:

```powershell
npm run lint
npm test
npm run build
npm run check:backend
```

`npm run check:backend` runs backend ESLint and the Node test suite. The backend suite needs a dedicated test MongoDB database (`TEST_MONGODB_URI` can point to it); the test helper drops that database at startup. Never point it at production.

The Redis integration tests run when Redis is reachable at `127.0.0.1:6379` or at `REDIS_TEST_URL`. If Redis is not available, only those Redis-specific integration tests are reported as skipped rather than hanging or failing the entire backend suite. All other tests still run.

For a full check, use:

```powershell
npm run check:all
```

## 6. Registration eligibility

Student registration requires the configured institutional email domain, a valid 13-digit REC roll number (`^[0-9]{2}0735[0-9]{7}$`), a valid mobile number (stored as contact information, never verified by SMS), and successful institutional email OTP verification. The roster database, CSV import and roster policy have been removed. These checks verify the supplied institutional contact channels and roll-number format; they do not independently prove current enrollment. Public self-registration can only create a student account.

## 7. External production checks still required

These cannot be completed by editing source code alone:

1. Supply a real MongoDB Atlas staging URI and run the complete backend suite against real MongoDB.
2. Supply test Gmail SMTP credentials and perform a real email OTP registration and password-reset check. Optionally supply Twilio credentials to check SMS complaint notifications and status callbacks. Never paste credentials into chat or commit them.
4. Configure production Redis for multiple API instances, and private S3-compatible storage for multi-instance complaint uploads.
5. Run load tests against the actual deployment topology and monitor Atlas, Redis, CPU, memory and request latency. Do not claim a 1,000-concurrent-user capacity until this is measured.

## 8. Important safety

- Keep real `.env` files out of Git.
- Back up MongoDB before migrations and run migrations against staging first.
- Never use production data for automated tests; the test helper drops its configured database.
