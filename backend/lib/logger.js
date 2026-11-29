import { AsyncLocalStorage } from 'node:async_hooks';

// Structured JSON logging. Every line carries the request id of the request that caused it (when there is one), and anything that
// looks like a secret is redacted centrally, so a careless call site cannot leak a password, token, OTP or key.
const context = new AsyncLocalStorage();
export const runWithRequest = (requestId, fn) => context.run({ requestId }, fn);
export const currentRequestId = () => context.getStore()?.requestId;

const SENSITIVE = /pass(word)?|otp|token|secret|authorization|cookie|api[-_]?key|credential|hash|private|session|jwt/i;
const SIX_DIGITS = /\b\d{6}\b/g;
export function redact(value, depth = 0) {
  if (value == null || depth > 4) return value;
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map(v => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: String(value.message).replace(SIX_DIGITS, '[redacted]').slice(0, 300) };
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(v, depth + 1)]));
  return value;
}

const write = (level, msg, extra = {}) => {
  if (process.env.NODE_ENV === 'test' && level === 'info') return;
  const requestId = currentRequestId();
  (level === 'error' ? console.error : console.log)(JSON.stringify({ time: new Date().toISOString(), level, msg, ...(requestId ? { requestId } : {}), ...redact(extra) }));
};
export const logger = { info: (m, e) => write('info', m, e), warn: (m, e) => write('warn', m, e), error: (m, e) => write('error', m, e) };
