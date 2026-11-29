import crypto from 'node:crypto';
import User from '../models/User.js';
import RegistrationRequest from '../models/RegistrationRequest.js';
import { isOfficialEmail, isValidRollNumber, normalizeMobile } from '../lib/validators.js';
import { audit } from '../lib/audit.js';
import { notifyApplicant, createNotification, safeNotify } from './notificationService.js';
import { isDuplicateKey } from '../lib/duplicate.js';

const CLAIM_STALE_MS = 2 * 60 * 1000;
export const UNVERIFIED_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Eligibility without a maintained student roster: the server validates the official
 * institutional email, the college roll-number format, and the mobile number format. Account
 * activation requires successful verification of the institutional email OTP, and nothing else:
 * the mobile number is stored as contact information only and is never verified by SMS.
 * This confirms control of the institutional mailbox and the format of the details, not current enrollment.
 */
export async function checkEligibility(request) {
  if (!isOfficialEmail(request.email)) return { ok: false, reason: 'Email is not an authorized institutional address.' };
  if (!isValidRollNumber(request.rollNumber)) return { ok: false, reason: 'Roll number is not valid.' };
  if (!normalizeMobile(request.mobile)) return { ok: false, reason: 'Mobile number is not valid.' };
  return { ok: true };
}

async function reject(request, reason) {
  // Only a request that is still waiting can be rejected; a request another worker already activated is never downgraded.
  const res = await RegistrationRequest.updateOne({ _id: request._id, status: 'PENDING_VERIFICATION' }, { $set: { status: 'REJECTED', rejectionReason: reason, reviewedAt: new Date(), passwordHash: 'consumed' } });
  if (res.modifiedCount !== 1) return { outcome: 'not_claimed' };
  await audit(null, 'registration_rejected', 'RegistrationRequest', request._id, { reason }, { name: request.fullName, role: 'student' });
  await safeNotify(notifyApplicant, request, { type: 'registration_rejected', title: 'Registration not completed', message: reason });
  return { outcome: 'rejected', reason };
}

/**
 * Creates and activates the student account exactly once.
 * Atomicity without multi-document transactions (which standalone MongoDB lacks):
 *  1. A conditional update "claims" the request. It only succeeds when the email OTP is verified and nobody else holds
 *     a fresh claim, so concurrent calls, OTP replays and unverified requests can never activate an account.
 *  2. Unique indexes on the user collection are the final guard against duplicate accounts.
 *  3. A crash after the claim is recovered: a claim older than two minutes may be taken again, and an account that was
 *     already created for the same email and roll number is adopted instead of duplicated.
 * The role is always 'student'; no request field can influence it.
 */
export async function activateRequest(requestId, { source = 'registration' } = {}) {
  const token = crypto.randomUUID();
  const claimRes = await RegistrationRequest.updateOne(
    { _id: requestId, status: 'PENDING_VERIFICATION', 'emailOtp.verifiedAt': { $ne: null }, $or: [{ activationStartedAt: null }, { activationStartedAt: { $lt: new Date(Date.now() - CLAIM_STALE_MS) } }] },
    { $set: { activationStartedAt: new Date(), activationToken: token } }
  );
  const claimed = claimRes.modifiedCount === 1 ? await RegistrationRequest.findById(requestId).select('+passwordHash +activationToken') : null;
  // Re-read and compare the token: whoever wrote last owns the claim, so two racing workers can never both continue.
  if (!claimed || claimed.activationToken !== token) return { outcome: 'not_claimed' };

  const eligibility = await checkEligibility(claimed);
  if (!eligibility.ok) return reject(claimed, eligibility.reason);

  let user = await User.findOne({ $or: [{ email: claimed.email }, { rollNumber: claimed.rollNumber }, { collegeId: claimed.rollNumber }, { mobile: claimed.mobile }] });
  if (user && !(user.email === claimed.email && user.rollNumber === claimed.rollNumber && user.role === 'student')) {
    return reject(claimed, 'An account with these details already exists.');
  }
  if (!user) {
    try {
      user = await User.create({ name: claimed.fullName, collegeId: claimed.rollNumber, rollNumber: claimed.rollNumber, department: claimed.branch, year: claimed.academicYear, email: claimed.email, mobile: claimed.mobile, mobileVerified: false, username: claimed.rollNumber, password: claimed.passwordHash, role: 'student', isFirstLogin: false });
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      // A parallel worker created this very student a moment ago: adopt it. Anything else is a genuine conflict.
      user = await User.findOne({ email: claimed.email, rollNumber: claimed.rollNumber, role: 'student' });
      if (!user) return reject(claimed, 'An account with these details already exists.');
    }
  }
  const finished = await RegistrationRequest.updateOne({ _id: claimed._id, status: 'PENDING_VERIFICATION', activationToken: token }, { $set: { status: 'ACTIVATED', userId: user._id, activatedAt: new Date(), passwordHash: 'consumed', activationToken: null } });
  if (finished.modifiedCount !== 1) return { outcome: 'not_claimed' }; // someone else finished (or the claim was taken over)
  await audit(null, 'registration_activated', 'RegistrationRequest', claimed._id, { source }, { _id: user._id, name: user.name, role: 'student' });
  await safeNotify(notifyApplicant, claimed, { type: 'registration_completed', title: 'Welcome to Campus Care', message: 'Your registration is complete and your account is active. You can now sign in with your email, roll number or username.' });
  await safeNotify(createNotification, { userId: user._id, type: 'account_activated', title: 'Welcome to Campus Care', message: 'Your account is active. You can now submit and track complaints.', eventId: `registration:${claimed._id}:welcome` });
  return { outcome: 'activated', userId: user._id };
}

/** Removes unverified registration attempts (they hold a password hash and contact details) once they expire. */
export async function cleanupRegistrations(now = Date.now()) {
  const result = await RegistrationRequest.deleteMany({ status: 'PENDING_VERIFICATION', createdAt: { $lt: new Date(now - UNVERIFIED_TTL_MS) } });
  return result.deletedCount || 0;
}

/**
 * One-time policy for requests created under the old admin-approval workflow. Idempotent.
 *  - PENDING_APPROVAL with the email verified: all eligibility rules are re-checked, then the account is activated
 *    (or the request is rejected with the reason). Nobody is activated on the strength of the old record alone.
 *  - PENDING_APPROVAL where the email is not verified: sent back to PENDING_VERIFICATION; it expires and the student re-registers.
 *  - APPROVED becomes ACTIVATED (the account already exists). REJECTED is never touched.
 */
export async function migrateLegacyRegistrations() {
  const report = { activated: 0, rejected: 0, restarted: 0, relabelled: 0 };
  const relabelled = await RegistrationRequest.collection.updateMany({ status: 'APPROVED' }, { $set: { status: 'ACTIVATED' } });
  report.relabelled = relabelled.modifiedCount;
  const legacy = await RegistrationRequest.collection.find({ status: 'PENDING_APPROVAL' }).toArray();
  for (const doc of legacy) {
    const verified = Boolean(doc.emailOtp?.verifiedAt);
    if (!verified) { await RegistrationRequest.collection.updateOne({ _id: doc._id }, { $set: { status: 'PENDING_VERIFICATION' } }); report.restarted += 1; continue; }
    await RegistrationRequest.collection.updateOne({ _id: doc._id }, { $set: { status: 'PENDING_VERIFICATION', activationStartedAt: null } });
    const result = await activateRequest(doc._id, { source: 'migration' });
    if (result.outcome === 'activated') report.activated += 1; else report.rejected += 1;
  }
  return report;
}
