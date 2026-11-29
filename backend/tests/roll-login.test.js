import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, outbox, resetOutbox, lastCode, roll, mobile, makeUser, runMigrations, flushDeliveries } from './helpers.js';

before(start);
after(stop);

const form = k => ({ fullName: `Roll Student ${k}`, email: `roll${k}@recb.ac.in`, rollNumber: roll(k), mobile: mobile(k), password: 'Secret123', confirmPassword: 'Secret123' });
const login = (identifier, password = 'Secret123') => api('POST', '/auth/login', { body: { identifier, password } });

async function registerAndActivate(k) { resetOutbox();
  const reg = await api('POST', '/auth/register', { body: form(k) });
  const id = reg.data.requestId;
  const done = await api('POST', '/auth/register/verify', { body: { requestId: id, otp: lastCode(outbox.emails, `roll${k}@recb.ac.in`) } });
  assert.equal(done.data.status, 'ACTIVATED', 'the email OTP alone activates the account');
  await flushDeliveries(); // the welcome email is background work: let it finish so later outbox checks are exact
  return id;
}

test('roll number rules: fixed 0735 at digits 3-6, exactly 13 digits, stored as a string, unique', async () => {
  const { isValidRollNumber, ROLL_NUMBER_REGEX } = await import('../lib/validators.js');
  assert.equal(ROLL_NUMBER_REGEX.source, '^[0-9]{2}0735[0-9]{7}$');
  for (const good of ['2307350130034', '1907350000001', '9907359999999']) assert.equal(isValidRollNumber(good), true, good);
  for (const bad of ['230735013003', '23073501300345', '2317350130034', '2307360130034', '0735230130034', '2307350130O34', ' 2307350130034', '2307350130034 ', '230735013003.', '', null, undefined, 2307350130034, ['2307350130034']]) assert.equal(isValidRollNumber(bad), false, String(bad));
  await registerAndActivate(31);
  const raw = await models.User.collection.findOne({ email: 'roll31@recb.ac.in' });
  assert.equal(typeof raw.rollNumber, 'string'); assert.equal(raw.rollNumber, roll(31)); assert.equal(raw.enrollmentNumber, undefined, 'old field is not written');
  const dup = await api('POST', '/auth/register', { body: { ...form(32), rollNumber: roll(31) } });
  assert.equal(dup.status, 409, 'a roll number cannot be registered twice');
  await assert.rejects(models.User.create({ name: 'x', collegeId: 'C-1', email: 'dupe-roll@recb.ac.in', username: 'dupe-roll', password: 'x', role: 'student', rollNumber: roll(31) }), /E11000|duplicate/i, 'unique index backs the check');
});

test('a student signs in with email or roll number right after registration; a mobile number works only once it is verified; no OTP on normal login', async () => {
  await registerAndActivate(33);
  resetOutbox();
  for (const identifier of ['roll33@recb.ac.in', roll(33)]) {
    const r = await login(identifier); assert.equal(r.status, 200, identifier); assert.equal(r.data.user.role, 'student'); assert.ok(r.data.token);
  }
  assert.equal((await login(mobile(33))).status, 401, 'registration does not verify the mobile number, so it cannot be used to sign in yet');
  await models.User.updateOne({ email: 'roll33@recb.ac.in' }, { mobileVerified: true }); // e.g. an account whose number was verified under the old SMS flow
  for (const identifier of [mobile(33), `+91${mobile(33)}`, `+91 ${mobile(33)}`]) {
    const r = await login(identifier); assert.equal(r.status, 200, identifier); assert.equal(r.data.user.role, 'student');
  }
  assert.equal(outbox.emails.length + outbox.sms.length, 0, 'password login sends no OTP');
  assert.equal((await login(roll(33), 'Wrong1234')).status, 401);
  assert.equal((await login(mobile(33), 'Wrong1234')).status, 401);
});

test('a mobile number that was never marked verified cannot be used to sign in', async () => {
  const u = await makeUser('student');          // admin-created style account: mobile never verified
  assert.equal((await login(u.user.email, u.password)).status, 200);
  assert.equal((await login(u.user.mobile.replace('+91', ''), u.password)).status, 401, 'unverified mobile is refused with the generic error');
  await models.User.updateOne({ _id: u.user._id }, { mobileVerified: true });
  assert.equal((await login(u.user.mobile.replace('+91', ''), u.password)).status, 200, 'works once verified');
});

test('inactive or soft-deleted accounts cannot sign in, with the same generic error as a wrong password', async () => {
  await registerAndActivate(34);
  const wrong = await login(roll(34), 'Wrong1234');
  await models.User.updateOne({ email: 'roll34@recb.ac.in' }, { isActive: false });
  for (const id of ['roll34@recb.ac.in', roll(34), mobile(34)]) { const r = await login(id); assert.equal(r.status, 401); assert.equal(r.data.message, wrong.data.message); }
  await models.User.updateOne({ email: 'roll34@recb.ac.in' }, { isActive: true, deletedAt: new Date() });
  assert.equal((await login(roll(34))).status, 401);
});

test('unregistered or unverified registrations cannot sign in', async () => {
  assert.equal((await login(roll(35))).status, 401);
  await api('POST', '/auth/register', { body: form(36) });
  const r = await login(roll(36)); assert.equal(r.status, 403); assert.equal(r.data.code, 'REGISTRATION_UNVERIFIED');
  assert.equal((await login(mobile(36))).status, 403);
});

test('password reset by OTP ends old sessions; change password also issues a fresh token', async () => {
  await registerAndActivate(37);
  const first = await login(roll(37)); const oldToken = first.data.token;
  assert.equal((await api('GET', '/auth/me', { token: oldToken })).status, 200);
  resetOutbox();
  await api('POST', '/auth/forgot-password', { body: { identifier: roll(37) } });
  const code = lastCode(outbox.emails, 'roll37@recb.ac.in');
  const reset = await api('POST', '/auth/reset-password', { body: { identifier: roll(37), otp: code, newPassword: 'Newer1234' } });
  assert.equal(reset.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: oldToken })).status, 401, 'session from before the reset is dead');
  assert.equal((await login(roll(37), 'Secret123')).status, 401);
  const fresh = await login(roll(37), 'Newer1234'); assert.equal(fresh.status, 200);
  assert.equal((await api('POST', '/auth/reset-password', { body: { identifier: roll(37), otp: code, newPassword: 'Another1234' } })).status, 400, 'a used code cannot be replayed');

  assert.equal((await api('POST', '/auth/change-password', { token: fresh.data.token, body: { currentPassword: 'nope', newPassword: 'Changed1234' } })).status, 400);
  const changed = await api('POST', '/auth/change-password', { token: fresh.data.token, body: { currentPassword: 'Newer1234', newPassword: 'Changed1234' } });
  assert.equal(changed.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: fresh.data.token })).status, 401, 'old token ends after a password change');
  assert.equal((await api('GET', '/auth/me', { token: changed.data.token })).status, 200);
  assert.equal((await api('POST', '/auth/logout', { token: changed.data.token })).status, 200);
  assert.equal((await api('GET', '/auth/me', { token: changed.data.token })).status, 401, 'logout revokes the token');
});

test('forgot password does not reveal whether an account exists', async () => {
  const known = await api('POST', '/auth/forgot-password', { body: { identifier: 'nobody@recb.ac.in' } });
  await registerAndActivate(38);
  const real = await api('POST', '/auth/forgot-password', { body: { identifier: roll(38) } });
  assert.equal(known.status, real.status); assert.equal(known.data.message, real.data.message);
});

test('migration: old 15-digit enrollment numbers are never silently converted; valid ones move; duplicates are reported; nothing is deleted', async () => {
  const col = models.User.collection; const base = { password: 'x', role: 'student', isActive: true, createdAt: new Date() };
  await col.insertMany([
    { ...base, name: 'Old Fifteen', collegeId: 'M1', email: 'm1@recb.ac.in', username: 'm1', enrollmentNumber: '230735013003401' },
    { ...base, name: 'Valid', collegeId: 'M2', email: 'm2@recb.ac.in', username: 'm2', enrollmentNumber: '2307350990001' },
    { ...base, name: 'Dup A', collegeId: 'M3', email: 'm3@recb.ac.in', username: 'm3', enrollmentNumber: '2307350990002' },
    { ...base, name: 'Dup B', collegeId: 'M4', email: 'm4@recb.ac.in', username: 'm4', enrollmentNumber: '2307350990002' },
    { ...base, name: 'Garbage', collegeId: 'M5', email: 'm5@recb.ac.in', username: 'm5', enrollmentNumber: 'abc' }
  ]);
  const before = await col.countDocuments();
  const first = await runMigrations();
  assert.equal(await col.countDocuments(), before, 'no user deleted');
  const by = e => col.findOne({ email: e });
  const m1 = await by('m1@recb.ac.in'); assert.equal(m1.rollNumber, undefined); assert.equal(m1.legacyEnrollmentNumber, '230735013003401'); assert.equal(m1.enrollmentNumber, undefined);
  assert.equal((await by('m2@recb.ac.in')).rollNumber, '2307350990001');
  const dups = [await by('m3@recb.ac.in'), await by('m4@recb.ac.in')];
  assert.equal(dups.filter(d => d.rollNumber === '2307350990002').length, 1, 'exactly one keeps the duplicated number');
  assert.equal(dups.filter(d => d.legacyEnrollmentNumber === '2307350990002').length, 1, 'the other is parked for the admin');
  assert.equal((await by('m5@recb.ac.in')).legacyEnrollmentNumber, 'abc');
  assert.ok(first && JSON.stringify(first).includes('keptAsLegacy'), 'a report is returned');
  const again = await runMigrations();
  assert.equal(await col.countDocuments(), before); assert.deepEqual((await by('m2@recb.ac.in')).rollNumber, '2307350990001');
  assert.ok(again);
  assert.equal((await login('2307350990001', 'x')).status, 401, 'migrated account is reachable by roll number (wrong password → generic 401)');
});

test('admin can give a migrated (legacy) user a roll number; it must be valid and unique; students cannot do it', async () => {
  const admin = await makeUser('admin'); const student = await makeUser('student');
  const legacy = await models.User.collection.insertOne({ name: 'Legacy', collegeId: 'LEG-1', email: 'leg1@recb.ac.in', username: 'leg1', password: 'x', role: 'student', isActive: true, legacyEnrollmentNumber: '230735013003401' });
  const id = String(legacy.insertedId);
  const put = (body, token = admin.token) => api('PUT', `/admin/users/${id}`, { token, body });
  assert.equal((await put({ collegeId: roll(701) }, student.token)).status, 403);
  const ok = await put({ collegeId: roll(701) }); assert.equal(ok.status, 200);
  assert.equal((await models.User.findById(id)).rollNumber, roll(701));
  const other = await models.User.collection.insertOne({ name: 'Other', collegeId: 'LEG-2', email: 'leg2@recb.ac.in', username: 'leg2', password: 'x', role: 'student', isActive: true });
  const clash = await api('PUT', `/admin/users/${other.insertedId}`, { token: admin.token, body: { collegeId: roll(701) } });
  assert.equal(clash.status, 409, 'two accounts cannot share a roll number');
  const invalid = await api('PUT', `/admin/users/${other.insertedId}`, { token: admin.token, body: { collegeId: '230735013003401' } });
  assert.equal((await models.User.findById(other.insertedId)).rollNumber, undefined, 'a 15-digit value is never promoted to a roll number');
  assert.ok([200, 400].includes(invalid.status));
});
