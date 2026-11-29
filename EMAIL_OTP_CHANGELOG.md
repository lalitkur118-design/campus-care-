# Registration: email OTP only

Registration and account activation are verified by the **institutional email OTP only**. SMS OTP is no longer generated, stored, sent, verified or required.

## Flow
`Register → validate @recb.ac.in (+ configured legacy aliases), 13-digit roll number (college code 0735), mobile format → 6-digit email OTP via Gmail SMTP → verify → account activated automatically → login`

## OTP rules (unchanged, now for one channel)
- 6 digits from `crypto.randomInt`; only a bcrypt hash is stored, bound to `reg:<requestId>:email`.
- Expires after 10 minutes; at most 5 verification attempts (spent atomically before comparing); 60-second resend cooldown; a resend replaces the old code.
- A code is consumed once (conditional update); a replay returns 409 after activation.
- Activation is claimed atomically and only when `emailOtp.verifiedAt` is set; the role is always `student`.
- Existing rate limiters on register / verify / resend are unchanged.

## API
- `POST /api/auth/register` → `201 { requestId, status, emailVerified, resendCooldownSeconds, otpExpiresInSeconds, maxAttempts, message, delivery: { email } }`
- `POST /api/auth/register/verify` body `{ requestId, otp }` (optional `channel` must be `"email"`; `"sms"` → 400)
- `POST /api/auth/register/resend` body `{ requestId }` (same `channel` rule)
- `smsVerified` is no longer returned anywhere.

## Mobile number
Still collected and format-validated, stored on the user, and kept unique. It is **not** verified, never blocks activation, and new accounts get `mobileVerified: false`. Consequently a **new** account cannot sign in by mobile number (email, roll number or username work); accounts verified under the old SMS flow keep `mobileVerified: true`. No mobile number is ever deleted.

## Other behaviour changes
- Password-reset codes are sent by email only (they were also texted).
- Registration-lifecycle notifications (welcome / rejected) to a person without an account are email only (their number is unverified).
- Startup migration removes the retired `smsOtp` state from `registrationrequests` after the roll-number migration has used it once to mark previously verified mobiles. Legacy `PENDING_APPROVAL` requests with a verified email are now activated (an unverified SMS no longer matters).

## Twilio
Twilio is **not** used by registration or any OTP and registration works with no Twilio variables. The code and variables remain because an independent feature uses them: SMS complaint notifications (`notifyUser`), the delivery retry worker, the Admin "Email & SMS delivery" page and the signed status webhook `/api/webhooks/twilio/status`. Those variables are now documented as optional in `backend/.env.example`.
Note: complaint SMS notifications can now go to a mobile number that the student typed but never proved. Leave Twilio unconfigured if that is a concern.
