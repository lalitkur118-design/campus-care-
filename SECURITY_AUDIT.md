# Campus Care: security audit report

Scope: the whole repository (API, models, middleware, frontend). Method: source review plus automated tests that exercise each control through real HTTP calls against an isolated database. "Verified" below means an automated test in `backend/tests/` or `src/__tests__/` covers it and passed. Nothing here was tested against real email/SMS providers or MongoDB Atlas (see limits at the end).

## Findings and status

| # | Area | Finding (original state) | Status | Evidence |
|---|---|---|---|---|
| 1 | Registration | Admin approval step; pending-approval screen/notifications | **Removed**; automatic activation after institutional email/roll-number format checks + the email OTP (SMS OTP retired, see EMAIL_OTP_CHANGELOG.md) | `auth.test.js` (full flow, "approval workflow is gone"), `lifecycle.test.js` (migration) |
| 2 | Privilege escalation | Role could be influenced by request body | Role fixed to `student` server-side; client `role/isActive/status/userId` ignored | `auth.test.js` "self-registration can only ever create a student", "student cannot change their own role" |
| 3 | OTP storage | HMAC/plain hash | **bcrypt** (cost 10, configurable), scope-bound (`purpose:otp`) | `auth.test.js` (hash starts `$2`) |
| 4 | OTP brute force | Attempts counted after compare (race) | Attempt **spent atomically before comparing**; cap 5 holds under 25 parallel guesses | `auth.test.js` brute-force test (exactly 5 spent) |
| 5 | OTP replay / race | n/a | Code consumed with a conditional update; concurrent verifications activate exactly once; replay after activation → 409 | `auth.test.js` race test, replay assertion |
| 6 | Password reset | Same race class | Atomic attempt spend + single-use consume; concurrent reset: exactly one wins; sessions invalidated by `passwordChangedAt`; no account enumeration | `auth.test.js` |
| 7 | Sessions | No logout/revocation | JWT has `jti`; logout writes a deny-list entry (TTL index); expired/forged/`alg:none` tokens rejected | `auth.test.js` logout test |
| 8 | Default admin password | Printed to the console on seed | No password logging; admin only from env, never overwritten, forced change | code review, `seed` path |
| 9 | First login | Enforced only in the browser | **Now enforced by the API** (`PASSWORD_CHANGE_REQUIRED`) | `lifecycle.test.js` |
| 10 | NoSQL injection | Operators accepted in query/body | Blocking middleware + validators | `security.test.js` |
| 11 | IDOR | Staff could touch any complaint | Ownership/assignment checks in every complaint controller; files served only to owner/assigned staff/admin | `complaints.test.js`, `security.test.js` |
| 12 | File upload | Extension trust | Magic-byte sniffing, size/count limits, random stored names, authenticated download only | `complaints.test.js` upload test |
| 13 | Rate limiting | Login only | Auth, registration, OTP, resend and API-wide limits. `RATE_LIMIT_DISABLED` is now **ignored in production** | `security.test.js`; limiter code |
| 14 | TRUST_PROXY | Fixed `1`/unvalidated | Parsed strictly: hop count / named values / IP list; `true` refused | `lifecycle.test.js` |
| 15 | HTTPS | None | Optional `FORCE_HTTPS=true` → 426 for plain HTTP (health exempt); HSTS via helmet | code review (not integration-tested behind a real proxy) |
| 16 | CORS | n/a | Explicit allow-list from `CLIENT_URL`; unknown origins refused | `security.test.js` |
| 17 | Secrets in responses | n/a | No password, hashes, OTP, token internals in any response; audit log stores no secrets | `security.test.js` "secrets never leak" |
| 18 | Dev OTP logging | n/a | Only with `DEV_LOG_OTP=true` and `NODE_ENV≠production`; never in API responses | `lifecycle.test.js` |
| 19 | Data loss | Hard deletes | Soft deletes; migrations additive and idempotent; stale-registration cleanup touches only unverified requests >24 h | `security.test.js`, `lifecycle.test.js` |
| 20 | Duplicate mobile | n/a | Sparse unique index + application check (register, profile) | `auth.test.js` |

## Remaining risks (honest list)

1. **Token in `localStorage`**: an XSS flaw could steal a session. Mitigations: strict CSP, escaping, 8 h lifetime, server-side revocation. Moving to HttpOnly cookies was evaluated and not done (cross-origin SPA/API would require CSRF tokens + `SameSite=None`); revisit if both are served from one domain.
2. **Enrollment verification limitation.** The roster subsystem has been removed. A valid institutional email, roll-number format and verified mobile prove control of the provided channels and format, not current student enrollment.
3. **Unverified externally**: real Gmail delivery, real Twilio delivery (including Indian DLT rules), MongoDB Atlas behaviour (transactions are not used; atomic single-document updates are), TLS/proxy behaviour. All delivery code paths were tested with mock providers only.
4. **Twilio** is called through the REST API with `fetch` (no SDK). "Accepted" is not "delivered": real delivery is recorded only when you configure `TWILIO_STATUS_CALLBACK_URL`; the callback `POST /api/webhooks/twilio/status` verifies Twilio's signature (tested with generated signatures, **not** with real Twilio traffic).
5. **Rate limiting needs Redis for 2+ instances.** Limits are shared through Redis when `REDIS_URL` is set (tested against a real Redis server, including outage and recovery). If Redis is down, counting falls back to per-instance memory (never off), or answers 503 with `RATE_LIMIT_FAIL_MODE=closed`. During an outage, a multi-instance deployment therefore enforces N× the limit. Production refuses to start without Redis unless `RATE_LIMIT_ALLOW_MEMORY=true`.
6. **Delivery claims** use a per-claim lease token and conditional updates; the cross-process claim test is skipped on FerretDB and must be run against real MongoDB (`TEST_MONGODB_URI`).
7. **Dependency audit**: `npm audit` was not part of the pass criteria; run it before release (the load-test tool `autocannon` is a dev dependency and is not needed in production: `npm ci --omit=dev`).
8. **No penetration test** by an independent party was performed.
9. Email addresses and phone numbers are stored in clear text (needed for delivery). Database-level encryption/Atlas encryption at rest is a deployment setting.

## Test method limits

All integration tests ran against **FerretDB 1.24 (SQLite)** because a real `mongod` could not be installed in the build sandbox. FerretDB does not support some operators and partial indexes, so a few behaviours (notably the "one in-flight registration per email" partial unique index) were not exercised exactly as MongoDB/Atlas would. Run the backend suite once against a real MongoDB (`TEST_MONGODB_URI`) before go-live.

## Update: hardening round 2

| Area | Before | Now | Evidence |
|---|---|---|---|
| Shared rate limiting | In-memory only | Redis store, separate policies for login, registration, OTP send, OTP verify, reset, API; per-IP and per-target keys; fail-safe on Redis outage | `rate-limit-redis.test.js` (real Redis) |
| Account lockout DoS | Attacker could lock a victim's account | Escalating temporary delays keyed by account+IP; account-wide ceiling only slows, always expires; no permanent lock from unauthenticated requests; generic errors; audit of suspicious activity | `login-throttle.test.js` |
| Delivery reliability | Single-process retry | Atomic claim with lease token, lease expiry, crash recovery, jittered exponential backoff, max attempts, states QUEUED/PROCESSING/ACCEPTED/DELIVERED/FAILED/PERMANENTLY_FAILED | `delivery-reliability.test.js` |
| SMS delivery status | n/a | Signed Twilio status webhook moves ACCEPTED → DELIVERED / PERMANENTLY_FAILED; forged callbacks rejected | `delivery-reliability.test.js` |
| Image storage | Local disk | `STORAGE_DRIVER=s3` (private bucket, signature-checked uploads, random names, signed URLs only after authorization, orphan cleanup); local only for development or one instance | `storage.test.js` |
| Registration eligibility | Roster-based checking removed | Institutional email + roll-number format + email OTP required | `auth.test.js` |
| Activation / reset claims | Conditional update only | Unique claim token re-read after the claim, so two racing workers cannot both proceed | `auth.test.js` |
| Observability | Basic | Request IDs, redaction of secrets/OTPs, `/api/ready`, token-protected `/api/metrics` | `observability.test.js` |

**Test-environment limit found in this round:** FerretDB can lose one of two simultaneous updates to different fields of one document (observed about 1 in 40 bursts). MongoDB cannot. The race tests therefore assert the safety invariants (never more than one account, audit entry or password change) on every run and require immediate completion only when `TEST_MONGODB_URI` points at real MongoDB. Two tests (registration burst, password-reset concurrency) showed rare intermittent failures on FerretDB before this was understood; the reset test has not been re-examined beyond repeated clean runs.

**Session invalidation fix:** the previous check compared whole seconds, so a token issued in the same second as a password change or reset stayed valid. Tokens now carry `tv` (a per-user token version bumped on password change, reset, admin reset and admin recovery) and are rejected on mismatch. Covered by `roll-login.test.js`.
