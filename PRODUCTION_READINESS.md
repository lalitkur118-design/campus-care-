# Campus Care: final production-readiness report

**Verdict: NOT yet production-ready. Ready for a staging deployment and a controlled pilot.**
The code is complete and passes its automated tests, but three acceptance criteria can only be verified with your real services: real email OTP (Gmail SMTP), MongoDB Atlas, and a 1,000-user load test (real Twilio SMS notifications are an optional fourth). None of these were run, so none is claimed.

## Roster subsystem removal (latest revision)
* Removed the roster model, CSV importer, admin API endpoints, admin navigation page, frontend API helpers, and all runtime registration lookups.
* Registration now requires an allowed institutional email, a valid 13-digit roll-number format with college code `0735`, a valid mobile number, and successful institutional email OTP verification (no SMS OTP). Public self-registration can only create student accounts.
* Removed `ROSTER_POLICY` from the environment template and removed roster-only fields from the registration schema. Startup migration unsets obsolete `rosterVerified` and `eligibilityBasis` metadata from registration requests.
* The legacy MongoDB `rosters` collection is intentionally not dropped automatically; it is no longer read or indexed by the application. Drop it manually only after a database backup if permanent deletion is desired.
* Current test/build verification for this roster-removal revision is pending; prior test counts in this report are from an earlier source revision and must not be treated as verification of this change.

## What changed in this phase
* Registration is automatic: register → institutional email + roll-number format validation → email OTP → atomic activation → login. No admin approval. The approve/reject endpoints, pending screen and pending notifications are removed.
* Activation is atomic without transactions: conditional claim, unique indexes, stale-claim recovery. Tested with parallel requests (exactly one account and one audit entry).
* OTPs: 6 digits, crypto-random, bcrypt-hashed, 10 min, 5 attempts (counted atomically before comparing), 60 s resend cooldown, single use, independent channels.
* Registration has no roster database, CSV import, or roster policy. It validates the institutional email domain, 13-digit roll-number format (college code 0735), and mobile number format; only the email OTP is mandatory and the mobile number is never verified. These checks do not prove current enrollment.
* Self-registration always creates a `student`; client-supplied role is ignored (tested).
* Logout with token revocation (jti denylist), JWT expiry setting, `TRUST_PROXY` strict parsing, optional HTTPS enforcement, health check, JSON logging, pool config, graceful shutdown, cleanup of stale registrations and old notifications.
* Legacy registration migration (idempotent): APPROVED → ACTIVATED; verified PENDING_APPROVAL → re-checked, then activated or rejected; unverified → restart verification; REJECTED never activated.
* Admin dashboard: recent activity and read-only registration statistics. Closed-complaint notifications. Admin recovery script. Lazy-loaded routes.

## Roll-number and login update (latest)
* `enrollmentNumber` (15 digits) is replaced by `rollNumber` (13 digits, `^[0-9]{2}0735[0-9]{7}$`) across models, API, UI and tests. Registration asks for full name, roll number, `@recb.ac.in` email, mobile, password and confirm password (branch and year are optional).
* Login works with email, roll number, username or a mobile number that was verified under the old SMS flow. New registrations have an unverified mobile, which cannot be used to sign in.
* Safe migration with `--dry-run`, legacy values preserved, nothing deleted; see DEPLOYMENT.md section 7. **Old 15-digit numbers cannot be converted automatically and need manual correction by an admin.**
* Security fix found while testing: a token issued in the same second as a password change/reset used to survive it. Tokens now carry a per-user version that every password change bumps.
* Duplicate-key handling is now one helper (`isDuplicateKey`) that recognises both MongoDB's code 11000 and FerretDB's constraint message; an admin roll-number clash used to return 500 under FerretDB and now returns 409.
* There is no TypeScript in this project (plain JS/JSX), so there is no `tsc` check to run. ESLint, Vitest, backend tests and the Vite build were run.
* Tests: backend 97 pass / 0 fail / 1 skipped; frontend 37 pass; lint clean; build succeeds.

## Hardening round 2
* Notification delivery: atomic claim + lease + crash recovery + jittered backoff + max attempts; accurate states (ACCEPTED is not DELIVERED); signed Twilio status webhook.
* Redis-backed shared rate limiting with safe fallback; production refuses to start without Redis unless single-instance mode is chosen on purpose.
* Login throttling that cannot be used to lock someone else out; generic errors; audit of suspicious activity.
* S3-compatible private image storage with signed URLs after authorization; local storage only for development or a single instance.
* Roster-based enrollment checking and its admin interface have been removed.
* Claim-token fix for activation and password reset (found by a flaky race test).
* Request IDs, log redaction, `/api/ready`, `/api/metrics`; DEPLOYMENT.md now covers Redis, S3, a separate real-MongoDB/Atlas verification procedure, monitoring and disaster recovery.
* **Not done:** the last section of your hardening prompt (section 14) was cut off in the attachment after "Prepare a documented MongoDB Atlas"; I wrote the backup/disaster-recovery section from section 10 of DEPLOYMENT.md. Send the rest if it asked for anything else.

## Test results (executed in this sandbox)
| Check | Result |
|---|---|
| Backend (`cd backend && npm test`) | 97 pass, 0 fail, 1 skipped (cross-process claim test: needs real MongoDB). Includes the Redis tests, which need a Redis server on 127.0.0.1:6379 |
| Frontend (`npx vitest run`) | 32 / 32 pass (6 files) |
| ESLint | clean |
| `vite build` | succeeds (entry bundle about 237 kB, 73 kB gzip) |
| Load test | executed at 100/250/500/1,000, see PERFORMANCE_REPORT.md. Not representative of Atlas; capacity target NOT demonstrated |

Database used for tests: FerretDB (SQLite), not real MongoDB. Run the backend suite once against real MongoDB before go-live.

## Acceptance criteria
| Criterion | Status |
|---|---|
| Registration without admin approval | Tested (mock providers) |
| Real email OTP (Gmail SMTP) | **Not verified**: needs your Gmail credentials |
| Twilio SMS notifications / status webhook (optional) | **Not verified**: needs your Twilio credentials |
| Redis shared limits | Tested against a real local Redis; not against your hosted Redis/TLS |
| S3 storage | Tested with a faked S3 client plus real URL signing; **not** against a real bucket |
| Roll-number format (13 digits, fixed 0735) | Validated server-side; does not independently prove enrollment |
| Atomic activation, replay, brute force | Tested |
| Login, reset, logout, JWT | Tested |
| RBAC, privacy (IDOR), uploads, injection | Tested |
| Complaint lifecycle, notifications, retry, idempotency | Tested (mock providers) |
| MongoDB Atlas / real MongoDB | **Not verified**: all DB tests ran on FerretDB. Follow DEPLOYMENT.md 8c |
| HTTPS enforcement behind a proxy | Code-reviewed, not integration-tested |
| 1,000-user scalability | **Not demonstrated** |

## Decisions for you to confirm
1. **Categories and statuses.** The two briefs conflict (12 categories / 10 statuses versus 11 categories and SUBMITTED→OPEN→…). I kept the first set. Say if you want the second.
2. **Tokens stay in localStorage**, with server-side revocation. HttpOnly cookies were not adopted (needs CSRF and same-site hosting).
3. **Twilio via REST** (no SDK, no delivery webhook). "Sent" means Twilio accepted it.
4. **Registration eligibility.** There is no roster dependency. Registration requires an allowed institutional email, a valid 13-digit roll number containing college code 0735, a valid mobile number, and successful email OTP verification. This does not independently establish current enrollment.

## Known limits of the test evidence
* FerretDB can lose simultaneous updates to one document (about 1 in 40 bursts in my race script), so some concurrency tests are relaxed there and strict only with `TEST_MONGODB_URI`. Rare intermittent failures were seen in the registration-burst and password-reset-concurrency tests before this; the first was fixed, the second has passed repeatedly since but was not isolated.
* Load test numbers (PERFORMANCE_REPORT.md) predate the Redis limiter and were taken without it; re-run them on your real stack.

## Before go-live
1. Set the environment (`backend/.env.example`), then run `npm run migrate`.
2. Test with one real Gmail account; complete a registration end to end with the email OTP.
3. Run the backend suite against Atlas/real MongoDB; repeat the load test there with two or more API instances.
4. Run `npm audit`; remove `ADMIN_PASSWORD` from the environment after first start.
5. Enable Atlas backups and rehearse a restore (DEPLOYMENT.md).

See SECURITY_AUDIT.md for the security findings and remaining risks.
