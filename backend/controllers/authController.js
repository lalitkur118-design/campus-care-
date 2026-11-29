import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import RegistrationRequest from '../models/RegistrationRequest.js';
import { signToken } from '../middleware/authMiddleware.js';
import RevokedToken from '../models/RevokedToken.js';
import { passwordProblem, normalizeMobile } from '../lib/validators.js';
import { newOtpState, otpMatches, otpUnusable, cooldownRemaining, OTP_MAX_ATTEMPTS } from '../lib/otp.js';
import { sendEmailOtp, emailReady } from '../services/otpDelivery.js';
import { sendEmail, renderEmail } from '../services/emailService.js';
import { audit } from '../lib/audit.js';
import { beginLogin, loginSucceeded, clearAccountThrottle } from '../lib/loginThrottle.js';
import { isDuplicateKey } from '../lib/duplicate.js';

/** Failed-login records keep only a masked form of what was typed: people sometimes paste a password into the username box. */
const maskIdentifier = value => (value.length <= 3 ? '***' : `${value.slice(0, 3)}***(${value.length})`);
/** One canonical form of what was typed: phone numbers collapse to +91XXXXXXXXXX, so '+91', '0' or spaces cannot be used to dodge the throttle. */
const canonicalIdentifier = raw => { const v = String(raw ?? '').trim().toLowerCase(); return normalizeMobile(v) || v; };
const isMobileIdentifier = v => /^\+91[6-9]\d{9}$/.test(v);
/** Email, roll number or username match any account; a mobile number matches only a number marked mobileVerified (proven under the retired SMS flow); new registrations leave it unverified. */
const accountQuery = v => (isMobileIdentifier(v) ? { mobile: v, mobileVerified: true } : { $or: [{ username: v }, { email: v }, { rollNumber: v }] });
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function publicUser(user) {
  return { id: user._id, name: user.name, collegeId: user.collegeId, rollNumber: user.rollNumber, department: user.department, year: user.year, hostel: user.hostel, email: user.email, mobile: user.mobile, username: user.username, role: user.role, isFirstLogin: user.isFirstLogin, isActive: user.isActive };
}

export async function login(req, res) {
  const identifier = canonicalIdentifier(req.body.identifier ?? req.body.username);
  const { password } = req.body;

  // Throttle BEFORE touching the user record. The answer depends only on the text typed in and the caller's IP, never on whether
  // an account exists, so it cannot be used to discover accounts; and nothing is written to the account, so strangers cannot lock it.
  const gate = await beginLogin(identifier, req.ip);
  if (!gate.allowed) {
    if (gate.newlyLocked) await audit(req, 'login_throttled', 'User', '', { reason: gate.reason, retryAfterSec: gate.retryAfterSec }, { name: maskIdentifier(identifier) });
    res.set('Retry-After', String(gate.retryAfterSec));
    return res.status(429).json({ message: `Too many sign-in attempts. Try again in ${Math.ceil(gate.retryAfterSec / 60)} minute(s), or reset your password.`, retryAfterSeconds: gate.retryAfterSec });
  }

  const user = await User.findOne(accountQuery(identifier)).select('+password');
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH); // equalise timing
    const pending = await RegistrationRequest.findOne(isMobileIdentifier(identifier) ? { mobile: identifier } : { $or: [{ email: identifier }, { rollNumber: identifier }] }).sort({ createdAt: -1 }).select('+passwordHash');
    if (pending && await bcrypt.compare(password, pending.passwordHash)) {
      if (pending.status === 'PENDING_VERIFICATION') return res.status(403).json({ code: 'REGISTRATION_UNVERIFIED', message: 'Finish verifying your email address to complete registration.' });
      if (pending.status === 'REJECTED') return res.status(403).json({ code: 'REGISTRATION_REJECTED', message: `Your registration was rejected${pending.rejectionReason ? `: ${pending.rejectionReason}` : '.'}` });
    }
    await audit(req, 'login_failed', 'User', '', { identifier: maskIdentifier(identifier) }, { name: maskIdentifier(identifier) });
    return res.status(401).json({ message: 'Invalid credentials' });
  }
  const valid = await bcrypt.compare(password, user.password);
  if (!valid || !user.isActive || user.deletedAt) {
    if (!valid) await audit(req, 'login_failed', 'User', user._id, {}, user);
    return res.status(401).json({ message: 'Invalid credentials' });
  }
  const wasKnown = gate.known;
  await loginSucceeded(identifier, req.ip);
  await audit(req, 'login', 'User', user._id, wasKnown ? {} : { newLocation: true }, user);
  return res.json({ token: signToken(user), user: publicUser(user) });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json({ message: problem });
  const user = await User.findById(req.user._id).select('+password');
  // The current password is mandatory unless the account is still on an admin-issued temporary password.
  if (!user.isFirstLogin && !(currentPassword && await bcrypt.compare(currentPassword, user.password))) return res.status(400).json({ message: 'Current password is incorrect' });
  user.password = await bcrypt.hash(newPassword, 12);
  user.isFirstLogin = false;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  await audit(req, 'password_changed', 'User', user._id);
  res.json({ token: signToken(user), user: publicUser(user) });
}

export async function logout(req, res) {
  // Revoke this exact token until it would have expired anyway.
  if (req.tokenId) { try { await RevokedToken.create({ jti: req.tokenId, expiresAt: new Date(req.tokenExp * 1000) }); } catch (error) { if (!isDuplicateKey(error)) throw error; } }
  await audit(req, 'logout', 'User', req.user._id);
  res.json({ message: 'Signed out' });
}

export function me(req, res) { res.json({ user: publicUser(req.user) }); }

export async function updateProfile(req, res) {
  const update = {};
  if (req.body.name !== undefined) update.name = req.body.name;
  if (req.body.hostel !== undefined) update.hostel = req.body.hostel;
  if (req.body.mobile !== undefined) { const mobile = normalizeMobile(req.body.mobile); if (!mobile) return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' }); update.mobile = mobile; if (mobile !== req.user.mobile) update.mobileVerified = false; /* a changed number is unproven, so it cannot be used to sign in until re-verified */ }
  try { await User.updateOne({ _id: req.user._id }, update, { runValidators: true }); }
  catch (error) { if (isDuplicateKey(error)) return res.status(409).json({ message: 'That mobile number is already registered to another account' }); throw error; }
  const user = await User.findById(req.user._id);
  await audit(req, 'profile_updated', 'User', user._id, { fields: Object.keys(update) });
  res.json({ user: publicUser(user) });
}

/* ── Forgot / reset password (6-digit OTP, 10 min, 5 attempts, 60 s cooldown) ── */

const GENERIC = { message: 'If an account matches, a verification code has been sent to its registered email address.' };

export async function forgotPassword(req, res) {
  const identifier = canonicalIdentifier(req.body.identifier);
  const user = await User.findOne(accountQuery(identifier)).select('+passwordReset');
  if (user && user.isActive && !user.deletedAt && cooldownRemaining(user.passwordReset) === 0) {
    const { otp, state } = await newOtpState(`reset:${user._id}`);
    user.passwordReset = state;
    await user.save();
    if (emailReady()) await sendEmailOtp(user.email, otp, 'password reset');
    await audit(req, 'password_reset_requested', 'User', user._id, {}, user);
  }
  res.json(GENERIC);
}

export async function resetPassword(req, res) {
  const identifier = canonicalIdentifier(req.body.identifier);
  const { otp, newPassword } = req.body;
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json({ message: problem });
  const user = await User.findOne(accountQuery(identifier)).select('+password +passwordReset');
  const fail = { message: 'Invalid or expired code' };
  if (!user || !user.isActive) return res.status(400).json(fail);
  if (!user.passwordReset?.hash) return res.status(400).json(fail);
  const scope = `reset:${user._id}`;
  // Spend an attempt atomically before comparing: parallel guesses cannot exceed the cap.
  const spentRes = await User.updateOne({ _id: user._id, 'passwordReset.attempts': { $lt: OTP_MAX_ATTEMPTS } }, { $inc: { 'passwordReset.attempts': 1 } });
  const spent = spentRes.modifiedCount === 1 ? await User.findById(user._id).select('+passwordReset') : null;
  if (!spent) return res.status(400).json({ message: 'Too many incorrect attempts. Request a new code.' });
  const unusable = otpUnusable(spent.passwordReset);
  if (unusable) return res.status(400).json({ message: unusable });
  if (!(await otpMatches(spent.passwordReset.hash, otp, scope))) return res.status(400).json({ message: 'Incorrect code.' });
  // Single use: first CLAIM the code (clears it and stamps a unique token), then only the token holder may change the password.
  const claim = crypto.randomUUID();
  const claimRes = await User.updateOne({ _id: user._id, 'passwordReset.hash': spent.passwordReset.hash }, { $set: { 'passwordReset.hash': null, resetClaim: claim } });
  const owner = claimRes.modifiedCount === 1 ? await User.findById(user._id).select('+resetClaim') : null;
  if (!owner || owner.resetClaim !== claim) return res.status(400).json({ message: 'Invalid or expired code' });
  const hashed = await bcrypt.hash(newPassword, 12);
  await User.updateOne({ _id: user._id, resetClaim: claim }, { $set: { password: hashed, passwordReset: { hash: null, expiresAt: null, attempts: 0, lastSentAt: null }, resetClaim: null, isFirstLogin: false, passwordChangedAt: new Date() }, $inc: { tokenVersion: 1 } });
  await clearAccountThrottle([user.email, user.username, user.rollNumber]);
  await audit(req, 'password_reset', 'User', user._id, {}, user);
  await sendEmail({ to: user.email, subject: 'Your Campus Care password was changed', text: 'Your password was just reset. If this was not you, contact the administrator immediately.', html: renderEmail({ heading: 'Password changed', message: 'Your password was just reset. If this was not you, contact the administrator immediately.' }) });
  res.json({ message: 'Password updated. You can now sign in.' });
}
