import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { start, stop, api, models, makeUser, resetOutbox, outbox, lastCode, enroll, mobile } from './helpers.js';
import { redact, logger, runWithRequest } from '../lib/logger.js';

let student;
before(async () => { await start(); student = await makeUser('student'); });
after(async () => { delete process.env.METRICS_TOKEN; await stop(); });

test('every response carries a request id; a well-formed incoming id is kept, a malformed one replaced', async () => {
  const a = await api('GET', '/health'); assert.match(a.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  const b = await api('GET', '/health', { headers: { 'X-Request-Id': 'trace-abc-12345' } }); assert.equal(b.headers.get('x-request-id'), 'trace-abc-12345');
  const c = await api('GET', '/health', { headers: { 'X-Request-Id': 'bad id\twith spaces' } }); assert.notEqual(c.headers.get('x-request-id'), 'bad id\twith spaces');
});

test('logger redacts secrets, OTP-looking codes and tokens, and stamps the request id', () => {
  const clean = redact({ password: 'hunter2', otp: '123456', nested: { authToken: 'abc', Authorization: 'Bearer x', ok: 'visible' }, list: [{ apiKey: 'k' }], err: new Error('code 654321 failed') });
  assert.equal(clean.password, '[redacted]'); assert.equal(clean.otp, '[redacted]'); assert.equal(clean.nested.authToken, '[redacted]'); assert.equal(clean.nested.Authorization, '[redacted]');
  assert.equal(clean.nested.ok, 'visible'); assert.equal(clean.list[0].apiKey, '[redacted]'); assert.ok(!JSON.stringify(clean).includes('654321'));
  const lines = []; const orig = console.log; console.log = l => lines.push(l);
  try { runWithRequest('req-1234567', () => logger.warn('probe', { password: 'p', user: 'u1' })); } finally { console.log = orig; }
  const line = JSON.parse(lines[0]); assert.equal(line.requestId, 'req-1234567'); assert.equal(line.password, '[redacted]'); assert.equal(line.user, 'u1');
});

test('readiness reports dependencies without leaking details; health stays minimal', async () => {
  const ready = await api('GET', '/ready'); assert.equal(ready.status, 200);
  assert.deepEqual(Object.keys(ready.data).sort(), ['db', 'ready', 'redis', 'rateLimitStore', 'storage'].sort());
  assert.equal(ready.data.db, 'up'); assert.equal(ready.data.redis, 'not_configured'); assert.equal(ready.data.rateLimitStore, 'per-instance');
  assert.ok(!/mongodb:|@|password/i.test(JSON.stringify(ready.data)));
});

test('metrics: off by default, token-protected, low-cardinality and free of personal data', async () => {
  assert.equal((await api('GET', '/metrics')).status, 404, 'disabled without METRICS_TOKEN');
  process.env.METRICS_TOKEN = 'metrics-token-metrics-token-1234';
  assert.equal((await api('GET', '/metrics')).status, 401);
  assert.equal((await api('GET', '/metrics', { token: 'wrong-wrong-wrong-wrong-wrong-12' })).status, 401);
  await api('GET', `/complaints/${'a'.repeat(24)}`, { token: student.token });
  const res = await api('GET', '/metrics', { token: process.env.METRICS_TOKEN });
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /text\/plain/);
  assert.match(res.data, /campus_care_http_requests_total\{.*route="\/api\/complaints\/:id".*\} \d+/);
  assert.match(res.data, /campus_care_db_up 1/); assert.match(res.data, /campus_care_deliveries\{status="QUEUED"\}/);
  assert.ok(!res.data.includes(student.user.email) && !res.data.includes('a'.repeat(24)) && !res.data.includes(student.token), 'no emails, ids or tokens as label values');
});

test('auth responses are never cacheable', async () => {
  const r = await api('POST', '/auth/login', { body: { identifier: student.user.username, password: 'nope-nope' } });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('JWT checks: tokens without an id (jti), with a wrong algorithm, or for a deactivated user are refused', async () => {
  const noJti = jwt.sign({ sub: String(student.user._id) }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
  assert.equal((await api('GET', '/auth/me', { token: noJti })).status, 401, 'replay-resistant tokens must carry a jti');
  const hs512 = jwt.sign({ sub: String(student.user._id), jti: 'x' }, process.env.JWT_SECRET, { algorithm: 'HS512', expiresIn: '1h' });
  assert.equal((await api('GET', '/auth/me', { token: hs512 })).status, 401, 'algorithm is pinned to HS256');
  const victim = await makeUser('student');
  assert.equal((await api('GET', '/auth/me', { token: victim.token })).status, 200);
  await models.User.updateOne({ _id: victim.user._id }, { isActive: false });
  assert.equal((await api('GET', '/auth/me', { token: victim.token })).status, 401, 'deactivation takes effect immediately');
});

test('failed-login audit entries keep only a masked form of what was typed', async () => {
  await api('POST', '/auth/login', { body: { identifier: 'MySecretPassword99', password: 'x-wrong-x' }, ip: '10.9.9.9' });
  const entries = await models.AuditLog.find({ action: 'login_failed' }).lean();
  const blob = JSON.stringify(entries); assert.ok(!blob.includes('MySecretPassword99')); assert.ok(blob.includes('mys***(18)'));
});

test('production registration does not depend on a roster; the email OTP and valid institutional formats are required', async () => {
  const saved = process.env.NODE_ENV; resetOutbox();
  const form = k => ({ fullName: `Student ${k}`, email: `prod${k}@recb.ac.in`, rollNumber: enroll(900 + k), mobile: mobile(900 + k), branch: 'CSE', academicYear: '2nd Year', password: 'Secret-pass1', confirmPassword: 'Secret-pass1' });
  try {
    process.env.NODE_ENV = 'production';
    const reg = await api('POST', '/auth/register', { body: form(1) });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const emailOtp = lastCode(outbox.emails, 'prod1@recb.ac.in');
    assert.equal(outbox.sms.length, 0, 'production registration sends no SMS');
    const done = await api('POST', '/auth/register/verify', { body: { requestId: reg.data.requestId, otp: emailOtp } });
    assert.equal(done.status, 200); assert.equal(done.data.status, 'ACTIVATED');
    assert.ok(await models.User.exists({ email: 'prod1@recb.ac.in' }));
  } finally { process.env.NODE_ENV = saved; }
});
