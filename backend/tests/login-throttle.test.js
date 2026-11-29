import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, outbox, resetOutbox, lastCode, makeUser } from './helpers.js';
import { __resetLoginThrottleMemory } from '../lib/loginThrottle.js';

before(start); after(stop);
beforeEach(() => { __resetLoginThrottleMemory(); for (const k of ['LOGIN_LOCK_DELAYS_SEC', 'LOGIN_ACCOUNT_CEILING', 'LOGIN_ATTEMPT_LIMIT']) delete process.env[k]; });

const login = (identifier, password, ip) => api('POST', '/auth/login', { body: { identifier, password }, ip });
const bad = (identifier, n, ip) => Promise.all(Array.from({ length: n }, () => login(identifier, 'wrong-password', ip)));

test('five wrong passwords start a temporary lock for that IP only; it never touches the account record', async () => {
  const u = await makeUser('student');
  for (let i = 0; i < 5; i += 1) assert.equal((await login(u.user.username, 'wrong-password', '10.1.0.1')).status, 401);
  const locked = await login(u.user.username, u.password, '10.1.0.1');
  assert.equal(locked.status, 429, 'even the correct password is refused during the lock'); assert.ok(Number(locked.headers.get('retry-after')) > 0);
  // the account owner on another network is unaffected
  assert.equal((await login(u.user.username, u.password, '10.1.0.2')).status, 200);
  const stored = await models.User.findById(u.user._id).lean();
  assert.equal(stored.lockUntil, undefined); assert.equal(stored.failedLogins, undefined); assert.equal(stored.isActive, true);
  assert.ok(await models.AuditLog.exists({ action: 'login_throttled' }), 'suspicious activity is audited');
});

test('an attacker cannot lock the real student out: distributed guessing hits a ceiling, but known locations still sign in', async () => {
  process.env.LOGIN_ACCOUNT_CEILING = '12';
  const u = await makeUser('student');
  assert.equal((await login(u.user.username, u.password, '10.2.0.9')).status, 200, 'student signs in once from home (location becomes known)');
  for (let n = 1; n <= 5; n += 1) await bad(u.user.username, 3, `10.2.1.${n}`); // 15 guesses from 5 different IPs
  const stranger = await login(u.user.username, u.password, '10.2.2.1');
  assert.equal(stranger.status, 429, 'unknown location is throttled once the account-wide ceiling is hit');
  assert.equal((await login(u.user.username, u.password, '10.2.0.9')).status, 200, 'the student at the known location is NOT locked out');
  assert.equal((await models.User.findById(u.user._id)).isActive, true);
});

test('throttling answers are identical for real and non-existent accounts (no enumeration)', async () => {
  const u = await makeUser('student');
  const shape = async identifier => {
    const first = await login(identifier, 'wrong-password', '10.3.0.1');
    for (let i = 0; i < 4; i += 1) await login(identifier, 'wrong-password', '10.3.0.1');
    const locked = await login(identifier, 'wrong-password', '10.3.0.1');
    return { first: [first.status, first.data.message], locked: [locked.status, locked.data.message, locked.data.retryAfterSeconds] };
  };
  assert.deepEqual(await shape(u.user.username), await shape('no.such.person@recb.ac.in'));
  const real = await login(u.user.email, 'bad', '10.3.9.9'); const fake = await login('ghost@recb.ac.in', 'bad', '10.3.9.9');
  assert.deepEqual([real.status, real.data], [fake.status, fake.data]);
});

test('a legitimate login works again once the temporary lock has expired, and repeated abuse escalates', async () => {
  process.env.LOGIN_LOCK_DELAYS_SEC = '1,3';
  const u = await makeUser('student');
  await bad(u.user.username, 6, '10.4.0.1');
  assert.equal((await login(u.user.username, u.password, '10.4.0.1')).status, 429);
  await new Promise(r => setTimeout(r, 1300));
  assert.equal((await login(u.user.username, u.password, '10.4.0.1')).status, 200, 'lock expired by itself');
  await bad(u.user.username, 6, '10.4.0.1'); // second offence: counters were cleared by the success, so use a fresh pair to test escalation
  await new Promise(r => setTimeout(r, 1300));
  await bad(u.user.username, 6, '10.4.0.7'); await new Promise(r => setTimeout(r, 1300));
  await bad(u.user.username, 6, '10.4.0.7');
  const again = await login(u.user.username, u.password, '10.4.0.7');
  assert.equal(again.status, 429); assert.ok(again.data.retryAfterSeconds >= 2, 'second lock is longer than the first');
});

test('password reset recovers an account that is being throttled', async () => {
  resetOutbox();
  const u = await makeUser('student');
  await bad(u.user.username, 6, '10.5.0.1');
  assert.equal((await login(u.user.username, u.password, '10.5.0.1')).status, 429);
  await api('POST', '/auth/forgot-password', { body: { identifier: u.user.email }, ip: '10.5.0.1' });
  const code = lastCode(outbox.emails, u.user.email);
  assert.equal((await api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: code, newPassword: 'Brand-New-Pass1' }, ip: '10.5.0.1' })).status, 200);
  assert.equal((await login(u.user.username, 'Brand-New-Pass1', '10.5.0.1')).status, 200, 'lock no longer applies after ownership was proven');
});

test('concurrent guesses: at most five reach the password check, even when fired in parallel', async () => {
  const u = await makeUser('student');
  const results = await bad(u.user.username, 40, '10.6.0.1');
  assert.equal(results.filter(r => r.status === 401).length, 5, 'exactly the allowed five attempts were evaluated');
  assert.equal(results.filter(r => r.status === 429).length, 35);
  assert.equal((await login(u.user.username, u.password, '10.6.0.1')).status, 429);
});

test('a successful login refunds the attempt budget', async () => {
  const u = await makeUser('student');
  for (let round = 0; round < 3; round += 1) { await bad(u.user.username, 4, '10.7.0.1'); assert.equal((await login(u.user.username, u.password, '10.7.0.1')).status, 200); }
});
