# Campus Care — source changes and completion status

## Source baseline

This revision is based on the existing `campus-care-production-v3.zip` source archive. Existing pages, APIs, models, complaint workflow, authentication, OTP registration, notification delivery, and admin screens have been retained. No application rebuild was performed.

## Changes applied in this revision

1. **Local Vite CORS fallback:** explicitly allow `http://localhost:5173` and `http://localhost:5174` in local configuration. This addresses Vite selecting 5174 when 5173 is occupied. Production must still set `CLIENT_URL` to exact deployed origins.
2. **CORS regression coverage:** added an assertion that the 5174 Vite fallback origin is accepted while the existing unlisted-origin rejection remains.
3. **Redis integration test behavior:** Redis-specific tests now probe Redis before running. If Redis is unavailable, those tests are clearly skipped with an explanation instead of failing in `before` hooks, leaving an undefined Redis client for cleanup, and hanging while reconnect attempts continue. When Redis is available, the shared-limit, outage-fallback, recovery, and fail-closed tests still run.
4. **Rate-limit middleware validation:** disabled the express-rate-limit `singleCount` diagnostic for this intentional design, where separate IP and target limiters are chained on the same request. The two independent stores and limits remain active.
5. **Node engine declaration:** declared Node.js `>=22.22.2` for both packages to avoid using Node 22.16.0, which is below the frontend test toolchain's declared engine requirements.
6. **Verification scripts:** added `npm run check:backend` and `npm run check:all`.
7. **Local setup guide:** added `LOCAL_DEVELOPMENT.md` with Windows PowerShell setup, backend/frontend startup, test database safety, Redis test behavior, registration eligibility checks, and external production acceptance checks.

## Existing policies deliberately preserved

- Student self-registration activates automatically after the institutional email OTP is verified and server-side eligibility succeeds; there is no manual admin approval step.
- Registration only creates student accounts; privileged accounts remain admin-controlled.
- Roll-number policy remains the current source policy: 13 digits with college code `0735`. Legacy 15-digit values are not silently converted.
- The existing complaint assignment workflow remains as implemented in this source archive; no new AI auto-assignment feature was introduced.
- MongoDB/Mongoose remains the persistence layer; no Supabase dependency was added.

## Verification in this editing environment

- Source archive extracted and inspected.
- JavaScript syntax checks and package JSON checks are run as part of this revision's packaging process.
- Full `npm ci` could not complete within this environment's installation time limit. Node.js here is 22.16.0, below the newly documented minimum. Therefore frontend/backend lint, build, and full automated tests were not rerun here.
- No MongoDB Atlas, Redis service, Gmail SMTP credentials, Twilio credentials, or production deployment target was supplied in this editing turn. These integrations and load capacity cannot honestly be marked verified.

## Required operator acceptance checks

1. Install Node.js 22.22.2+ and run `npm ci` in the root and `backend` directories.
2. Run `npm run check:all` with a dedicated throw-away MongoDB test database. Start Redis to execute Redis-specific integration tests.
3. Run backend tests against a real MongoDB/Atlas staging database; do not use a production database because the test helper drops its database.
4. Test real Gmail delivery (and Twilio, if SMS notifications are enabled) using controlled accounts and verify email OTP expiry, resend cooldown and attempts.
6. Run the production migration on a staging copy, inspect indexes, and back up production before applying it.
7. Perform load and failure-recovery tests on the actual Atlas/Redis/storage/deployment configuration before claiming production readiness or 1,000 concurrent users.

**Status: source-level improvements applied; production readiness is not certified.**
