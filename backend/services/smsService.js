import { logger } from '../lib/logger.js';

let override = null;
// Tests inject a fake provider: async ({ to, body }) => ({ sid })
export function setSmsProvider(fn) { override = fn; }

export function smsConfigured() {
  return Boolean(override || (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID)));
}

/* ── Failure diagnostics ────────────────────────────────────────────────────
   When Twilio rejects (or never receives) a message, the operator needs to know WHY without the log leaking anything sensitive.
   Everything below produces only: a category, Twilio's HTTP status and error code, a sanitized message, a masked number. */

/** +919876543210 → +91*******10 (country prefix and last two digits only). */
export function maskPhone(value) {
  const s = String(value || '').replace(/[^\d+]/g, '');
  if (s.length < 6) return s ? '***' : '';
  return `${s.slice(0, s.startsWith('+') ? 3 : 2)}${'*'.repeat(Math.max(3, s.length - (s.startsWith('+') ? 5 : 4)))}${s.slice(-2)}`;
}

/** Removes anything that must never reach a log: configured Twilio secrets, SIDs, long hex tokens, URL credentials, phone numbers, 6-digit codes. */
export function sanitizeProviderMessage(text) {
  let out = String(text ?? '');
  for (const secret of [process.env.TWILIO_AUTH_TOKEN, process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_MESSAGING_SERVICE_SID]) {
    if (secret && secret.length >= 4) out = out.split(secret).join('[redacted]');
  }
  return out
    .replace(/\/\/[^/\s:@]+:[^/\s@]*@/g, '//[redacted]@')                              // user:pass@host
    .replace(/\b(AC|SK|MG|SM|PN)[0-9a-fA-F]{32}\b/g, '$1[redacted]')                    // Twilio SIDs (the Account SID is half of the credentials)
    .replace(/\b[0-9a-fA-F]{32,}\b/g, '[redacted]')                                     // anything shaped like an auth token / API secret
    .replace(/\+?\d[\d\s().-]{7,}\d/g, m => maskPhone(m))                                // phone numbers
    .replace(/\b\d{6}\b/g, '[redacted]')                                                 // one-time codes
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}

// Twilio error codes → category. https://www.twilio.com/docs/api/errors (codes below are the ones a REST "create message" call returns).
const BY_CODE = new Map([
  [20003, 'invalid_credentials'], [20005, 'invalid_credentials'], [20404, 'resource_not_found'],
  [21606, 'invalid_sender'], [21212, 'invalid_sender'], [21660, 'invalid_sender'], [21701, 'invalid_sender'], [21703, 'invalid_sender'], [21704, 'invalid_sender'], [21705, 'invalid_sender'], [21611, 'invalid_sender'],
  [21608, 'trial_restriction'], [21219, 'trial_restriction'], [21609, 'trial_restriction'],
  [21408, 'geo_permission'], [21215, 'geo_permission'], [21612, 'geo_permission'], [21610, 'recipient_opted_out'],
  [21211, 'invalid_recipient'], [21214, 'invalid_recipient'], [21614, 'invalid_recipient'], [21421, 'invalid_recipient'], [21217, 'invalid_recipient'],
  [20429, 'rate_limited'], [14107, 'rate_limited']
]);

// Fixed, static operator guidance per category (never built from provider text).
const HINTS = {
  not_configured: 'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID). No request was sent to Twilio.',
  network: 'The server could not reach api.twilio.com (DNS, firewall, proxy or outbound-network problem). No request reached Twilio, so Messaging Logs will be empty.',
  timeout: 'Twilio did not answer within 15 seconds. Check outbound connectivity and https://status.twilio.com.',
  invalid_credentials: 'Twilio rejected the credentials. Re-check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN (and that they belong to the same account / are not rotated).',
  resource_not_found: 'Twilio could not find the account or sender resource. Check TWILIO_ACCOUNT_SID, and TWILIO_MESSAGING_SERVICE_SID if used.',
  invalid_sender: 'The sender is not valid for this account. Check TWILIO_FROM (E.164, SMS-capable, owned by this account) or TWILIO_MESSAGING_SERVICE_SID (must contain a sender).',
  trial_restriction: 'Twilio trial accounts can only text numbers verified in the console (Phone Numbers → Verified Caller IDs), or the account needs upgrading.',
  geo_permission: 'SMS to this destination country is not enabled. Enable it under Messaging → Settings → Geo permissions (India: +91).',
  recipient_opted_out: 'The recipient has replied STOP to this sender; they must reply START.',
  invalid_recipient: 'Twilio considers the destination number invalid or not SMS-capable.',
  rate_limited: 'Twilio throttled the request (HTTP 429). It is temporary.',
  provider_unavailable: 'Twilio returned a 5xx error. It is temporary.',
  bad_request: 'Twilio rejected the request (HTTP 4xx) with an unrecognized error code; see twilioCode at https://www.twilio.com/docs/api/errors.',
  unknown: 'Unexpected failure while sending; see message.'
};

/** Pure classifier. `networkError` is the exception thrown by fetch (when there was no HTTP response at all). */
export function classifySmsFailure({ httpStatus, twilioCode, networkError } = {}) {
  if (networkError) {
    if (networkError.name === 'TimeoutError' || networkError.name === 'AbortError' || /timed? ?out/i.test(String(networkError.cause?.code || ''))) return 'timeout';
    if (networkError.cause?.code || networkError instanceof TypeError) return 'network';
    return 'unknown';
  }
  if (BY_CODE.has(Number(twilioCode))) return BY_CODE.get(Number(twilioCode));
  if (httpStatus === 401 || httpStatus === 403) return 'invalid_credentials';
  if (httpStatus === 404) return 'resource_not_found';
  if (httpStatus === 429) return 'rate_limited';
  if (httpStatus >= 500) return 'provider_unavailable';
  if (httpStatus >= 400) return 'bad_request';
  return 'unknown';
}

function missingConfig() {
  return [!process.env.TWILIO_ACCOUNT_SID && 'TWILIO_ACCOUNT_SID', !process.env.TWILIO_AUTH_TOKEN && 'TWILIO_AUTH_TOKEN', !(process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID) && 'TWILIO_FROM|TWILIO_MESSAGING_SERVICE_SID'].filter(Boolean);
}

// One structured line per failure. The request id is stamped by the logger (AsyncLocalStorage) so the line can be matched to the client's
// X-Request-Id header; background retries have no request, so they carry deliveryId instead.
function logSmsFailure({ kind, to, deliveryId, httpStatus, twilioCode, networkCode, message, startedAt, extra = {} }) {
  logger.error('sms delivery failed', {
    channel: 'sms', provider: 'twilio', kind, httpStatus, twilioCode, networkCode,
    sender: process.env.TWILIO_MESSAGING_SERVICE_SID ? 'messaging_service' : 'from_number',
    to: maskPhone(to), deliveryId, durationMs: startedAt ? Date.now() - startedAt : undefined,
    message: sanitizeProviderMessage(message), hint: HINTS[kind], ...extra
  });
}

// Twilio Programmable SMS via its REST API (no SDK dependency needed).
export async function sendSms({ to, body, deliveryId }) {
  if (!smsConfigured()) {
    const missing = missingConfig();
    logSmsFailure({ kind: 'not_configured', to, deliveryId, message: 'SMS provider is not configured', extra: { missing } });
    return { sent: false, kind: 'not_configured', error: 'SMS provider is not configured' };
  }
  const startedAt = Date.now();
  let response = null;
  try {
    if (override) { const info = await override({ to, body }); return { sent: true, messageId: info?.sid || '' }; }
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const params = new URLSearchParams({ To: to, Body: body });
    if (process.env.TWILIO_MESSAGING_SERVICE_SID) params.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID); else params.set('From', process.env.TWILIO_FROM);
    if (process.env.TWILIO_STATUS_CALLBACK_URL) params.set('StatusCallback', process.env.TWILIO_STATUS_CALLBACK_URL);
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params, signal: AbortSignal.timeout(15000)
    });
    let jsonOk = true;
    const data = await response.json().catch(() => { jsonOk = false; return {}; });
    // 4xx (invalid number, unsubscribed, bad credentials) will not fix itself; 429 and 5xx are temporary.
    if (!response.ok) {
      const kind = classifySmsFailure({ httpStatus: response.status, twilioCode: data.code });
      logSmsFailure({ kind, to, deliveryId, httpStatus: response.status, twilioCode: data.code, message: data.message || 'request failed', startedAt, extra: jsonOk ? {} : { nonJsonResponse: true } });
      return { sent: false, kind, httpStatus: response.status, twilioCode: data.code, permanent: response.status >= 400 && response.status < 500 && response.status !== 429, error: sanitizeProviderMessage(`Twilio ${response.status}: ${data.message || 'request failed'}`) };
    }
    return { sent: true, messageId: data.sid || '' };
  } catch (error) {
    // No HTTP response (response === null) means the request never completed: DNS, connection, TLS, proxy or timeout.
    const kind = override ? 'unknown' : classifySmsFailure({ networkError: error });
    logSmsFailure({ kind, to, deliveryId, networkCode: error.cause?.code || error.code, message: [error.message, error.cause?.message].filter(Boolean).join(': '), startedAt, extra: { errorName: error.name, ...(response ? {} : { reachedTwilio: false }) } });
    const code = Number(error.status || error.statusCode);
    return { sent: false, kind, permanent: code >= 400 && code < 500 && code !== 429, error: sanitizeProviderMessage(error.message || error) };
  }
}
