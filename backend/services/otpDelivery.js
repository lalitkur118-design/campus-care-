import { sendEmail, renderEmail, emailConfigured } from './emailService.js';

const devLog = () => process.env.DEV_LOG_OTP === 'true' && process.env.NODE_ENV !== 'production';

// OTPs are delivered by EMAIL ONLY (Gmail SMTP). No SMS provider is imported or called from this module.
// In explicit local-dev mode (DEV_LOG_OTP=true, never in production) an unconfigured mailer counts as ready: the code goes to the server console.
export function emailReady() { return emailConfigured() || devLog(); }

// OTPs are sent directly and are never stored in notification/delivery records or logs (except explicit local dev mode).
export async function sendEmailOtp(to, otp, purpose) {
  const text = `Your Campus Care ${purpose} code is ${otp}. It expires in 10 minutes. Do not share it with anyone.`;
  if (devLog()) console.log(`[dev-otp] email ${to} ${purpose}: ${otp}`);
  if (devLog() && !emailConfigured()) return { sent: true, dev: true };
  return sendEmail({ to, subject: `Campus Care ${purpose} code`, text, html: renderEmail({ heading: `Your ${purpose} code`, message: text }) });
}
