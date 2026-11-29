export const COLLEGE_CODE = '0735';

function domainList(value) { return (value || '').split(',').map(d => d.trim().toLowerCase()).filter(Boolean); }
export function allowedEmailDomains() {
  return [...new Set([...domainList(process.env.ALLOWED_EMAIL_DOMAINS || 'recb.ac.in'), ...domainList(process.env.LEGACY_EMAIL_DOMAINS)])];
}

export function isOfficialEmail(email) {
  if (typeof email !== 'string') return false;
  const value = email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) return false;
  return allowedEmailDomains().includes(value.split('@')[1]);
}

// Roll number, e.g. 2307350130034: 2-digit academic year, fixed college code 0735, 7-digit serial. Exactly 13 digits.
export const ROLL_NUMBER_REGEX = /^[0-9]{2}0735[0-9]{7}$/;
export function isValidRollNumber(value) {
  return typeof value === 'string' && ROLL_NUMBER_REGEX.test(value) && value.substring(2, 6) === COLLEGE_CODE;
}

// Accepts 10-digit Indian mobiles (optionally +91 / 91 / 0 prefixed); returns E.164 or null.
export function normalizeMobile(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[\s()-]/g, '');
  const match = digits.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return match ? `+91${match[1]}` : null;
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters';
  if (password.length > 128) return 'Password is too long';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) return 'Password needs an uppercase letter, a lowercase letter and a number';
  return null;
}

export function escapeRegex(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
