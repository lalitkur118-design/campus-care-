# Campus Care – roster subsystem removal

## Registration policy after this change

Student self-registration now requires:

1. An email address in the configured institutional domain (`ALLOWED_EMAIL_DOMAINS`, plus any explicitly configured legacy domains).
2. A roll number matching the existing 13-digit format with college code `0735` (`^[0-9]{2}0735[0-9]{7}$`).
3. A valid mobile number.
4. Successful institutional email OTP verification (this originally also required an SMS OTP; see EMAIL_OTP_CHANGELOG.md).

After the email OTP is verified, the server activates a student account automatically. The client cannot select a privileged role. Duplicate email, roll number, college ID, and mobile checks remain in place.

**Important limitation:** without an authoritative roster, the system cannot establish that a person is currently enrolled. Institutional email control, number format and OTPs are not proof of enrollment.

## Removed

- Mongoose `Roster` model.
- Roster CSV parser/import/list/enable-disable controller.
- Admin `/roster` API endpoints.
- Admin sidebar entry and roster management page.
- Frontend roster API helpers and lazy route.
- Registration-time roster lookups and production registration gate.
- `ROSTER_POLICY` from the backend environment template.
- Roster/fallback fields from the registration request schema and admin registration UI.

## Migration and existing database

Startup migrations remove the obsolete `rosterVerified` and `eligibilityBasis` fields from registration request documents. The old MongoDB `rosters` collection is not dropped automatically; this update preserves existing database data. If permanent deletion is desired, take and verify a backup first, then drop the unused collection manually using `db.rosters.drop()`.

Remove `ROSTER_POLICY` from any existing `backend/.env`; the application ignores it now.

## Verification

- All backend JavaScript files pass `node --check` syntax validation in this editing environment.
- Full backend tests, frontend tests, lint and production build were not run because this archive does not include installed `node_modules` and dependencies were not installed in this environment.
- Run `npm ci` in the project root and `backend`, then run `npm run check:all` from the project root.
