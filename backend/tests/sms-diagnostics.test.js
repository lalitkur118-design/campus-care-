import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, outbox, resetOutbox, lastCode, enroll, mobile } from './helpers.js';
import { setSmsProvider, sendSms, classifySmsFailure, maskPhone, sanitizeProviderMessage } from '../services/smsService.js';

before(start);
after(stop);

// Secrets that must never appear in any log line, response or returned error.
const SID = `AC${'a1b2c3d4'.repeat(4)}`; const TOKEN = 'f'.repeat(8) + '0123456789abcdef0123456789abcdef'.slice(0, 24); const SERVICE = `MG${'9'.repeat(32)}`;
const TO = '+919876543210';
const fakeProvider = async msg => { if (outbox.failSms) throw new Error('twilio down'); outbox.sms.push(msg); return { sid: `s${outbox.sms.length}` }; };

const realFetch = global.fetch; const realError = console.error; let lines = [];
function useRealTwilio(extra = {}) {
  setSmsProvider(null);
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, TWILIO_FROM: '+15550000000', ...extra });
  console.error = (...a) => { lines.push(a.map(String).join(' ')); };
}
afterEach(() => {
  global.fetch = realFetch; console.error = realError; lines = [];
  for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'TWILIO_MESSAGING_SERVICE_SID']) delete process.env[k];
  setSmsProvider(fakeProvider); resetOutbox();
});
// Only calls to Twilio are intercepted; the test's own requests to the local API go through untouched.
const onlyTwilio = fake => { global.fetch = (url, init) => (String(url).startsWith('https://api.twilio.com/') ? fake(url, init) : realFetch(url, init)); };
const twilioReplies = (status, body) => { onlyTwilio(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })); };
const failureLog = () => { const l = lines.map(s => { try { return JSON.parse(s); } catch { return null; } }).filter(x => x?.msg === 'sms delivery failed'); return l.at(-1); };
const OTP = '482913';
const send = () => sendSms({ to: TO, body: `Your Campus Care registration code is ${OTP}. It expires in 10 minutes.` });
const assertNothingSensitive = (...texts) => {
  const all = texts.join('\n');
  for (const secret of [SID, TOKEN, SERVICE, TO, TO.slice(1), OTP, 'Basic ']) assert.ok(!all.includes(secret), `leaked ${secret.slice(0, 6)}…`);
};

/* ── classification of each failure family ─────────────────────────── */
const cases = [
  ['invalid credentials', 401, { code: 20003, message: 'Authenticate' }, 'invalid_credentials', true],
  ['invalid sender (From not owned)', 400, { code: 21606, message: "The 'From' phone number provided is not a valid, SMS-capable Twilio phone number." }, 'invalid_sender', true],
  ['invalid sender (not a valid From)', 400, { code: 21212, message: "The 'From' number is not a valid phone number" }, 'invalid_sender', true],
  ['trial account, unverified recipient', 400, { code: 21608, message: `The number ${TO} is unverified. Trial accounts may only send messages to verified numbers.` }, 'trial_restriction', true],
  ['geographic permission not enabled', 400, { code: 21408, message: `Permission to send an SMS has not been enabled for the region indicated by the 'To' number: ${TO}.` }, 'geo_permission', true],
  ['recipient opted out', 400, { code: 21610, message: 'Attempt to send to unsubscribed recipient' }, 'recipient_opted_out', true],
  ['invalid recipient', 400, { code: 21211, message: `The 'To' number ${TO} is not a valid phone number.` }, 'invalid_recipient', true],
  ['throttled', 429, { code: 20429, message: 'Too many requests' }, 'rate_limited', false],
  ['provider outage', 503, { message: 'Service unavailable' }, 'provider_unavailable', false],
  ['unknown 4xx code', 400, { code: 99999, message: 'Something else' }, 'bad_request', true]
];
for (const [name, status, body, kind, permanent] of cases) {
  test(`SMS failure → ${kind}: ${name}`, async () => {
    useRealTwilio(); twilioReplies(status, body);
    const r = await send();
    assert.equal(r.sent, false); assert.equal(r.kind, kind); assert.equal(r.httpStatus, status); assert.equal(r.twilioCode, body.code); assert.equal(r.permanent, permanent);
    const log = failureLog();
    assert.ok(log, 'a diagnostic line was written');
    assert.equal(log.kind, kind); assert.equal(log.httpStatus, status); assert.equal(log.twilioCode, body.code); assert.equal(log.provider, 'twilio'); assert.equal(log.to, maskPhone(TO));
    assert.ok(log.hint && log.hint.length > 10, 'operator guidance is present');
    assertNothingSensitive(lines.join('\n'), r.error);
  });
}

test('SMS failure → network: DNS / connection errors never reached Twilio', async () => {
  for (const code of ['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET']) {
    useRealTwilio(); lines = [];
    onlyTwilio(async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error(`getaddrinfo ${code} api.twilio.com`), { code }) }); });
    const r = await send();
    assert.equal(r.kind, 'network'); assert.equal(r.sent, false);
    const log = failureLog(); assert.equal(log.kind, 'network'); assert.equal(log.networkCode, code); assert.equal(log.reachedTwilio, false); assert.match(log.hint, /Messaging Logs will be empty/);
    assert.equal(log.httpStatus, undefined, 'no HTTP status because there was no response');
    assertNothingSensitive(lines.join('\n'), r.error);
  }
});

test('SMS failure → timeout', async () => {
  useRealTwilio(); onlyTwilio(async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); });
  const r = await send(); assert.equal(r.kind, 'timeout'); assert.equal(failureLog().kind, 'timeout'); assert.equal(r.permanent, false, 'timeouts stay retryable');
});

test('SMS failure → not_configured names the missing settings (not their values)', async () => {
  setSmsProvider(null); console.error = (...a) => lines.push(a.join(' '));
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: SID });
  const r = await sendSms({ to: TO, body: `code ${OTP}` });
  assert.equal(r.sent, false); assert.equal(r.kind, 'not_configured');
  const log = failureLog(); assert.deepEqual(log.missing, ['TWILIO_AUTH_TOKEN', 'TWILIO_FROM|TWILIO_MESSAGING_SERVICE_SID']);
  assertNothingSensitive(lines.join('\n'));
});

test('SMS failure: a non-JSON reply (e.g. a proxy error page) is still diagnosed', async () => {
  useRealTwilio(); onlyTwilio(async () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
  const r = await send(); assert.equal(r.kind, 'provider_unavailable'); assert.equal(failureLog().nonJsonResponse, true);
});

test('messaging-service sender is reported as such, and its SID is never logged', async () => {
  useRealTwilio({ TWILIO_MESSAGING_SERVICE_SID: SERVICE }); delete process.env.TWILIO_FROM;
  twilioReplies(400, { code: 21703, message: `Messaging service ${SERVICE} has no senders` });
  const r = await send(); assert.equal(r.kind, 'invalid_sender'); assert.equal(failureLog().sender, 'messaging_service'); assertNothingSensitive(lines.join('\n'), r.error);
});

test('a successful send writes no failure log', async () => {
  useRealTwilio(); twilioReplies(201, { sid: 'SM123', status: 'queued' });
  const r = await send(); assert.equal(r.sent, true); assert.equal(r.messageId, 'SM123'); assert.equal(failureLog(), undefined);
});

/* ── unit tests of the helpers ──────────────────────────────────────── */
test('maskPhone keeps only the country prefix and last two digits', () => {
  assert.equal(maskPhone('+919876543210'), '+91********10'); assert.ok(!maskPhone('+919876543210').includes('98765')); assert.equal(maskPhone(''), ''); assert.equal(maskPhone('123'), '***');
});
test('sanitizeProviderMessage strips SIDs, tokens, URL credentials, phone numbers, codes and configured secrets', () => {
  Object.assign(process.env, { TWILIO_AUTH_TOKEN: 'shortsecret99' });
  const out = sanitizeProviderMessage(`bad ${SID} key ${TOKEN} at https://user:pw@api.twilio.com for +919876543210 / 9876543210 code 123456 and shortsecret99`);
  for (const s of [SID, TOKEN, 'user:pw', '9876543210', '123456', 'shortsecret99']) assert.ok(!out.includes(s), `still contains ${s}`);
  assert.match(out, /api\.twilio\.com/, 'harmless host names are kept so the log stays useful');
  delete process.env.TWILIO_AUTH_TOKEN;
});
test('classifySmsFailure falls back sensibly on HTTP status when the code is unknown', () => {
  assert.equal(classifySmsFailure({ httpStatus: 401 }), 'invalid_credentials'); assert.equal(classifySmsFailure({ httpStatus: 404 }), 'resource_not_found');
  assert.equal(classifySmsFailure({ httpStatus: 429 }), 'rate_limited'); assert.equal(classifySmsFailure({ httpStatus: 500 }), 'provider_unavailable'); assert.equal(classifySmsFailure({}), 'unknown');
});

/* ── through the real HTTP endpoint ──────────────────────────────────── */
test('registration and resend send the code by email only: a failing Twilio is never contacted and cannot interfere', async () => {
  resetOutbox();
  const form = k => ({ fullName: `Student ${k}`, email: `stu${k}@recb.ac.in`, rollNumber: enroll(k), mobile: mobile(k), branch: 'CSE', academicYear: '2nd', password: 'Secret123', confirmPassword: 'Secret123' });
  useRealTwilio(); let twilioCalls = 0;
  onlyTwilio(async () => { twilioCalls += 1; return new Response(JSON.stringify({ code: 21608, message: 'Trial account' }), { status: 400, headers: { 'content-type': 'application/json' } }); });
  const reg = await api('POST', '/auth/register', { body: form(901) }); assert.equal(reg.status, 201, JSON.stringify(reg.data)); const id = reg.data.requestId;
  const first = lastCode(outbox.emails, 'stu901@recb.ac.in'); assert.match(first, /^\d{6}$/);
  await models.RegistrationRequest.updateOne({ _id: id }, { 'emailOtp.lastSentAt': new Date(Date.now() - 61000) });
  const before = await models.RegistrationRequest.findById(id).select('+emailOtp.hash');
  const r = await api('POST', '/auth/register/resend', { body: { requestId: id }, headers: { 'X-Request-Id': 'diag-request-0001' } });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.headers.get('x-request-id'), 'diag-request-0001');
  const after = await models.RegistrationRequest.findById(id).select('+emailOtp.hash');
  assert.notEqual(after.emailOtp.hash, before.emailOtp.hash); assert.equal(after.emailOtp.sends, before.emailOtp.sends + 1); assert.equal(after.emailOtp.attempts, 0);
  const again = await api('POST', '/auth/register/resend', { body: { requestId: id } });
  assert.equal(again.status, 429, 'cooldown applies'); assert.ok(again.data.retryAfterSeconds > 0);
  const done = await api('POST', '/auth/register/verify', { body: { requestId: id, otp: lastCode(outbox.emails, 'stu901@recb.ac.in') } });
  assert.equal(done.status, 200); assert.equal(done.data.status, 'ACTIVATED');
  assert.equal(twilioCalls, 0, 'Twilio was never called by the registration OTP workflow');
  assert.equal(lines.filter(l => l.includes('sms delivery failed')).length, 0);
  assertNothingSensitive(lines.join('\n'), JSON.stringify(r.data), first);
});
