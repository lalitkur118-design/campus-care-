import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_BCRYPT_COST = Number(process.env.OTP_BCRYPT_COST) || 10;

// Cryptographically secure 6-digit code.
export function generateOtp() { return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'); }

// The scope binds a code to one purpose and one record, so a code can never be replayed elsewhere.
export const hashOtp = (otp, scope) => bcrypt.hash(`${scope}:${otp}`, OTP_BCRYPT_COST);
export function otpMatches(hash, otp, scope) {
  if (!hash || typeof otp !== 'string' || !/^\d{6}$/.test(otp)) return Promise.resolve(false);
  return bcrypt.compare(`${scope}:${otp}`, hash);
}

export async function newOtpState(scope) {
  const otp = generateOtp();
  return { otp, state: { hash: await hashOtp(otp, scope), expiresAt: new Date(Date.now() + OTP_TTL_MS), attempts: 0, lastSentAt: new Date() } };
}

export function cooldownRemaining(state) {
  if (!state?.lastSentAt) return 0;
  return Math.max(0, Math.ceil((new Date(state.lastSentAt).getTime() + OTP_RESEND_COOLDOWN_MS - Date.now()) / 1000));
}

// Reasons a stored code cannot be used regardless of what the user typed. Returns null when usable.
export function otpUnusable(state) {
  if (!state?.hash) return 'No code has been issued. Request a new one.';
  if (!state.expiresAt || new Date(state.expiresAt).getTime() < Date.now()) return 'This code has expired. Request a new one.';
  return null;
}
