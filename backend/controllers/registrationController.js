import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import RegistrationRequest from '../models/RegistrationRequest.js';
import { normalizeMobile } from '../lib/validators.js';
import { newOtpState, otpMatches, otpUnusable, cooldownRemaining, OTP_RESEND_COOLDOWN_MS, OTP_MAX_ATTEMPTS, OTP_TTL_MS } from '../lib/otp.js';
import { sendEmailOtp, emailReady } from '../services/otpDelivery.js';
import { activateRequest } from '../services/registrationService.js';
import { pageParams, pageMeta, escapeRegex } from '../lib/http.js';
import { isDuplicateKey } from '../lib/duplicate.js';

const MAX_SENDS = 6;
const STALE_MS = 24 * 60 * 60 * 1000;
// A registration OTP is bound to ONE registration request and to the email channel; it can never verify anything else.
const scope = request => `reg:${request._id}:email`;
const OTP_FIELD = 'emailOtp';

function progress(request) {
  return { requestId: request._id, status: request.status, emailVerified: Boolean(request.emailOtp?.verifiedAt), resendCooldownSeconds: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000), otpExpiresInSeconds: Math.ceil(OTP_TTL_MS / 1000), maxAttempts: OTP_MAX_ATTEMPTS };
}
export function publicRequest(request) {
  const r = request.toObject ? request.toObject() : request;
  return { id: r._id, fullName: r.fullName, email: r.email, rollNumber: r.rollNumber, mobile: r.mobile, branch: r.branch, academicYear: r.academicYear, status: r.status, emailVerified: Boolean(r.emailOtp?.verifiedAt), rejectionReason: r.rejectionReason, createdAt: r.createdAt, activatedAt: r.activatedAt };
}

async function issueOtp(request) {
  const field = OTP_FIELD;
  const { otp, state } = await newOtpState(scope(request)); // only the bcrypt hash of the code is stored
  request[field].hash = state.hash; request[field].expiresAt = state.expiresAt; request[field].attempts = 0; request[field].lastSentAt = state.lastSentAt;
  request[field].sends = (request[field].sends || 0) + 1; request[field].verifiedAt = null;
  return sendEmailOtp(request.email, otp, 'registration');
}

export async function register(req, res) {
  if (!emailReady()) return res.status(503).json({ message: 'Registration is temporarily unavailable because email verification is not configured.' });
  // Only these fields are read. Any role or status supplied by the client is ignored: public registration always yields a student.
  const { fullName, email, rollNumber, password } = req.body;
  const branch = String(req.body.branch || '').trim();
  const academicYear = String(req.body.academicYear || '').trim() || `20${rollNumber.slice(0, 2)} batch`; // the first two digits of a roll number are the academic year
  const mobile = normalizeMobile(req.body.mobile);
  const emailLower = email.trim().toLowerCase();

  if (await User.exists({ $or: [{ email: emailLower }, { rollNumber }, { collegeId: rollNumber }, { mobile }] }))
    return res.status(409).json({ message: 'An account with these details already exists. Try signing in or resetting your password.' });

  let request = await RegistrationRequest.findOne({ status: 'PENDING_VERIFICATION', $or: [{ email: emailLower }, { rollNumber }] });
  if (request) {
    const stale = Date.now() - request.createdAt.getTime() > STALE_MS;
    if (!stale && request.email !== emailLower && request.rollNumber !== rollNumber) return res.status(409).json({ message: 'A registration for these details is already in progress.' });
    const wait = cooldownRemaining(request.emailOtp);
    if (wait > 0) return res.status(429).json({ message: `Please wait ${wait} seconds before trying again.`, retryAfterSeconds: wait });
    Object.assign(request, { fullName, email: emailLower, rollNumber, mobile, branch, academicYear, passwordHash: await bcrypt.hash(password, 12), createdAt: new Date(), activationStartedAt: null });
    request.emailOtp = {};
  } else {
    request = new RegistrationRequest({ fullName, email: emailLower, rollNumber, mobile, branch, academicYear, passwordHash: await bcrypt.hash(password, 12) });
  }
  const emailResult = await issueOtp(request);
  try { await request.save(); }
  catch (error) { if (isDuplicateKey(error)) return res.status(409).json({ message: 'A registration for these details is already in progress.' }); throw error; }
  res.status(201).json({ ...progress(request), message: emailResult.sent ? 'A 6-digit verification code has been sent to your registered email address.' : 'We could not send the verification code. Use resend to try again.', delivery: { email: emailResult.sent } });
}

async function loadRequest(id, res) {
  const request = await RegistrationRequest.findById(id);
  if (!request) { res.status(404).json({ message: 'Registration request not found' }); return null; }
  if (request.status === 'ACTIVATED') { res.status(409).json({ code: 'ALREADY_ACTIVATED', message: 'This registration is already complete. Please sign in.' }); return null; }
  if (request.status !== 'PENDING_VERIFICATION') { res.status(404).json({ message: 'Registration request not found or no longer awaiting verification' }); return null; }
  return request;
}

export async function resendOtp(req, res) {
  const request = await loadRequest(req.body.requestId, res); if (!request) return;
  const field = OTP_FIELD;
  if (request[field].verifiedAt) return res.status(400).json({ message: 'Your email is already verified' });
  const wait = cooldownRemaining(request[field]);
  if (wait > 0) return res.status(429).json({ message: `Please wait ${wait} seconds before requesting another code.`, retryAfterSeconds: wait });
  if ((request[field].sends || 0) >= MAX_SENDS) return res.status(429).json({ message: 'Too many codes requested. Start the registration again later.' });
  const result = await issueOtp(request); await request.save();
  if (!result.sent) return res.status(502).json({ message: 'We could not send the code. Please try again shortly.' });
  res.json({ ...progress(request), message: 'A new 6-digit verification code has been sent to your registered email address.' });
}

// Activates the account once the email is verified (idempotent: the claim in activateRequest lets exactly one caller finish).
// Also used when a code was already consumed but a crash or a lost response left the request unactivated, so nobody is stuck.
async function activateVerified(res, requestId) {
  const result = await activateRequest(requestId);
  const latest = await RegistrationRequest.findById(requestId);
  if (result.outcome === 'rejected') return res.status(422).json({ ...progress(latest), message: result.reason });
  return res.json({ ...progress(latest), message: result.outcome === 'activated' || latest.status === 'ACTIVATED' ? 'Email verified. Your account is active. You can now sign in.' : 'Email verified. Finishing your registration…' });
}

export async function verifyOtp(req, res) {
  const loaded = await loadRequest(req.body.requestId, res); if (!loaded) return;
  const { otp } = req.body; const field = OTP_FIELD;
  if (loaded[field].verifiedAt) return activateVerified(res, loaded._id);

  // 1. Spend an attempt atomically BEFORE comparing, so parallel guesses can never exceed the cap.
  // (updateOne + re-read: findOneAndUpdate cannot combine with select:false projections on every MongoDB-compatible server)
  const spentRes = await RegistrationRequest.updateOne(
    { _id: loaded._id, status: 'PENDING_VERIFICATION', [`${field}.verifiedAt`]: null, [`${field}.attempts`]: { $lt: OTP_MAX_ATTEMPTS } },
    { $inc: { [`${field}.attempts`]: 1 } }
  );
  const spent = spentRes.modifiedCount === 1 ? await RegistrationRequest.findById(loaded._id).select(`+${field}.hash`) : null;
  if (!spent) {
    const now = await RegistrationRequest.findById(loaded._id);
    if (now?.status === 'ACTIVATED' || now?.[field]?.verifiedAt) return res.json({ ...progress(now), message: 'Already verified' });
    return res.status(400).json({ message: 'Too many incorrect attempts. Request a new code.' });
  }

  // A parallel request may have consumed the code between our attempt-spend and this read: that is success, not an error.
  if (spent[field].verifiedAt) return res.json({ ...progress(spent), message: 'Already verified' });
  const unusable = otpUnusable(spent[field]);
  if (unusable) return res.status(400).json({ message: unusable });
  if (!(await otpMatches(spent[field].hash, otp, scope(spent)))) {
    return res.status(400).json({ message: 'Incorrect code.', attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - spent[field].attempts) });
  }

  // 2. Consume the code atomically: only one request can win it (replay and race protection).
  const consumedRes = await RegistrationRequest.updateOne(
    { _id: spent._id, [`${field}.hash`]: spent[field].hash, [`${field}.verifiedAt`]: null },
    { $set: { [`${field}.verifiedAt`]: new Date(), [`${field}.hash`]: null } }
  );
  const consumed = consumedRes.modifiedCount === 1 ? await RegistrationRequest.findById(spent._id) : null;
  if (!consumed) return res.json({ ...progress(await RegistrationRequest.findById(spent._id)), message: 'Already verified' });

  // 3. The email is verified: eligibility is re-checked on the server and the account is activated exactly once.
  return activateVerified(res, consumed._id);
}

/* ── Admin: read-only registration statistics (there is no manual approval) ── */

export async function listRequests(req, res) {
  const filter = {};
  if (['PENDING_VERIFICATION', 'ACTIVATED', 'REJECTED'].includes(req.query.status)) filter.status = req.query.status;
  if (typeof req.query.q === 'string' && req.query.q.trim()) { const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i'); filter.$or = [{ fullName: rx }, { email: rx }, { rollNumber: rx }]; }
  const paging = pageParams(req);
  const [items, total] = await Promise.all([RegistrationRequest.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit), RegistrationRequest.countDocuments(filter)]);
  res.json({ requests: items.map(publicRequest), pagination: pageMeta(total, paging) });
}

export async function registrationStats(req, res) {
  const since = new Date(Date.now() - 30 * 86400000);
  const [activated, inProgress, rejected, recentActivated, recentRejected] = await Promise.all([
    RegistrationRequest.countDocuments({ status: 'ACTIVATED' }), RegistrationRequest.countDocuments({ status: 'PENDING_VERIFICATION' }), RegistrationRequest.countDocuments({ status: 'REJECTED' }),
    RegistrationRequest.countDocuments({ status: 'ACTIVATED', activatedAt: { $gte: since } }), RegistrationRequest.countDocuments({ status: 'REJECTED', reviewedAt: { $gte: since } })
  ]);
  res.json({ activated, inProgress, rejected, last30Days: { activated: recentActivated, rejected: recentRejected } });
}
