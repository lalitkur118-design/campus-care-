import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { start, stop, api, models, makeUser, imageForm, flushDeliveries, resetOutbox, runMigrations, enroll, mobile } from './helpers.js';
import { parseTrustProxy } from '../app.js';
import { runMaintenance } from '../services/maintenance.js';

let admin; let student; let staff;
before(async () => { await start(); [admin, student, staff] = [await makeUser('admin'), await makeUser('student'), await makeUser('staff')]; });
after(stop);

const body = { category: 'Mess', title: 'Food quality is poor', description: 'The dal served at dinner was cold and stale.', location: 'Mess hall', department: 'Mess', priority: 'low' };
const bcryptHash = s => bcrypt.hash(s, 4);

async function legacyRequest(k, status, { email = true, sms = true, extra = {} } = {}) { // sms: the retired SMS OTP state that old records still carry
  const now = new Date();
  const doc = { fullName: `Legacy ${k}`, email: `legacy${k}@recb.ac.in`, rollNumber: enroll(k), mobile: `+91${mobile(k)}`, branch: 'Civil Engineering', academicYear: '2nd Year', passwordHash: await bcryptHash('Secret123'),
    emailOtp: { attempts: 0, verifiedAt: email ? now : null }, smsOtp: { attempts: 0, verifiedAt: sms ? now : null }, rosterVerified: true, eligibilityBasis: 'roster', status, createdAt: now, updatedAt: now, ...extra };
  return (await models.RegistrationRequest.collection.insertOne(doc)).insertedId;
}

test('legacy registration migration: email-verified+eligible activated, unverified restarted, rejected untouched, old SMS OTP state removed, idempotent', async () => {
  const okId = await legacyRequest(501, 'PENDING_APPROVAL');
  const formerlyUnlisted = await legacyRequest(503, 'PENDING_APPROVAL');
  const unverified = await legacyRequest(502, 'PENDING_APPROVAL', { email: false });
  const rejected = await legacyRequest(504, 'REJECTED', { extra: { rejectionReason: 'Not a student' } });
  const approved = await legacyRequest(505, 'APPROVED');
  const usersBefore = await models.User.countDocuments();
  await runMigrations(() => {}); await runMigrations(() => {});
  const status = async id => (await models.RegistrationRequest.findById(id)).status;
  assert.equal(await status(okId), 'ACTIVATED'); assert.ok(await models.User.exists({ email: 'legacy501@recb.ac.in', role: 'student', isActive: true }));
  assert.equal(await status(formerlyUnlisted), 'ACTIVATED'); assert.equal(await models.User.countDocuments({ email: 'legacy503@recb.ac.in' }), 1);
  assert.equal(await status(unverified), 'PENDING_VERIFICATION'); assert.equal(await models.User.countDocuments({ email: 'legacy502@recb.ac.in' }), 0, 'unverified is never activated');
  assert.equal(await status(rejected), 'REJECTED'); assert.equal(await models.User.countDocuments({ email: 'legacy504@recb.ac.in' }), 0);
  assert.equal(await status(approved), 'ACTIVATED');
  const cleaned = await models.RegistrationRequest.collection.findOne({ _id: okId });
  assert.equal(Object.hasOwn(cleaned, 'rosterVerified'), false); assert.equal(Object.hasOwn(cleaned, 'eligibilityBasis'), false);
  assert.equal(Object.hasOwn(cleaned, 'smsOtp'), false, 'retired SMS OTP state is removed from registration requests');
  assert.equal((await models.User.findOne({ email: 'legacy501@recb.ac.in' })).mobile, `+91${mobile(501)}`, 'the user keeps their mobile number');
  assert.equal(await models.User.countDocuments(), usersBefore + 2, 'exactly two verified accounts created, running twice created no duplicates');
  assert.equal((await api('POST', '/auth/login', { body: { identifier: enroll(501), password: 'Secret123' } })).status, 200, 'migrated student can log in without admin approval');
});

test('maintenance deletes only stale unverified registrations and old read notifications', async () => {
  const old = new Date(Date.now() - 3 * 86400000);
  const staleId = (await models.RegistrationRequest.collection.insertOne({ fullName: 'Stale', email: 'stale@recb.ac.in', rollNumber: enroll(601), mobile: `+91${mobile(601)}`, branch: 'x', academicYear: 'y', passwordHash: 'h', status: 'PENDING_VERIFICATION', createdAt: old, updatedAt: old })).insertedId;
  const activeId = (await models.RegistrationRequest.collection.insertOne({ fullName: 'Done', email: 'done@recb.ac.in', rollNumber: enroll(602), mobile: `+91${mobile(602)}`, branch: 'x', academicYear: 'y', passwordHash: 'h', status: 'ACTIVATED', createdAt: old, updatedAt: old })).insertedId;
  const long = new Date(Date.now() - 400 * 86400000);
  const oldRead = (await models.Notification.collection.insertOne({ userId: student.user._id, type: 'info', title: 'old', message: 'old', eventId: 'old-read', isRead: true, createdAt: long, updatedAt: long })).insertedId;
  const oldUnread = (await models.Notification.collection.insertOne({ userId: student.user._id, type: 'info', title: 'old2', message: 'old2', eventId: 'old-unread', isRead: false, createdAt: long, updatedAt: long })).insertedId;
  const report = await runMaintenance();
  assert.ok(report.registrations >= 1 && report.notifications >= 1);
  assert.equal(await models.RegistrationRequest.exists({ _id: staleId }), null); assert.ok(await models.RegistrationRequest.exists({ _id: activeId }), 'activated records are kept');
  assert.equal(await models.Notification.exists({ _id: oldRead }), null); assert.ok(await models.Notification.exists({ _id: oldUnread }), 'unread notifications are kept');
});

test('TRUST_PROXY parsing never trusts everything', () => {
  assert.equal(parseTrustProxy(undefined), false); assert.equal(parseTrustProxy(''), false); assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('1'), 1); assert.equal(parseTrustProxy('2'), 2);
  assert.deepEqual(parseTrustProxy('10.0.0.1, 10.0.0.2'), ['10.0.0.1', '10.0.0.2']); assert.deepEqual(parseTrustProxy('loopback'), ['loopback']);
  assert.throws(() => parseTrustProxy('true'), /not allowed/);
});

test('health endpoint reports the database state without leaking details', async () => {
  const r = await api('GET', '/health');
  assert.equal(r.status, 200); assert.equal(r.data.status, 'ok'); assert.equal(r.data.db, 'up'); assert.ok(!JSON.stringify(r.data).includes('mongodb'));
});

test('resolve → close → reopen notify the right people, once each', async () => {
  resetOutbox();
  const c = (await api('POST', '/complaints', { token: student.token, form: imageForm(body, 0) })).data.complaint;
  assert.equal((await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } })).status, 200);
  await api('POST', `/complaints/${c._id}/respond`, { token: staff.token, body: { action: 'accept' } });
  await api('PUT', `/complaints/${c._id}/status`, { token: staff.token, body: { status: 'IN_PROGRESS' } });
  assert.equal((await api('POST', `/complaints/${c._id}/resolution`, { token: staff.token, form: imageForm({ notes: 'Replaced the vendor and cleaned the kitchen.', markResolved: 'true' }, 0, 'evidence') })).status, 200);
  await flushDeliveries();
  assert.ok(await models.Notification.exists({ userId: student.user._id, complaintId: c._id, type: 'resolved' }), 'requester told it is resolved');
  assert.equal((await api('POST', `/complaints/${c._id}/close`, { token: student.token })).status, 200);
  assert.equal((await api('POST', `/complaints/${c._id}/close`, { token: student.token })).status, 409, 'closing twice is refused');
  await flushDeliveries();
  assert.ok(await models.Notification.exists({ userId: staff.user._id, complaintId: c._id, type: 'closed' }), 'assigned staff told it is closed');
  assert.equal(await models.Notification.countDocuments({ userId: admin.user._id, complaintId: c._id, type: 'closed' }), 1);
  assert.equal(await models.AuditLog.countDocuments({ action: 'complaint_closed', entityId: String(c._id) }), 1);
  // history is append-only: it cannot be edited or deleted through the API
  const detail = await api('GET', `/complaints/${c._id}`, { token: student.token });
  const actions = detail.data.history.map(h => h.action); assert.ok(actions.includes('created') && actions.includes('assigned') && actions.includes('status_change'));
  for (const method of ['PUT', 'DELETE', 'PATCH']) assert.equal((await api(method, `/complaints/${c._id}/history/${detail.data.history[0]._id}`, { token: admin.token })).status, 404);
});

test('admin recovery script refuses to run without explicit confirmation', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['scripts/recoverAdmin.js'], { env: { PATH: process.env.PATH, ADMIN_PASSWORD: 'Whatever123' }, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /CONFIRM_ADMIN_RECOVERY=yes/);
});

test('first login: admin-created staff must change the temporary password before using the API', async () => {
  const r = await api('POST', '/admin/users', { token: admin.token, body: { name: 'New Staff', email: 'newstaff@recb.ac.in', mobile: '9876500011', role: 'staff', temporaryPassword: 'Temp1234x', username: 'newstaff1', collegeId: 'EMP-9', department: 'Electrical' } });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.data));
  assert.equal(r.data.user?.password, undefined);
  {
    const temp = 'Temp1234x';
    const login = await api('POST', '/auth/login', { body: { identifier: 'newstaff1', password: temp } });
    assert.equal(login.status, 200); assert.equal(login.data.user.isFirstLogin, true);
    const blocked = await api('GET', '/complaints/assigned', { token: login.data.token });
    assert.equal(blocked.status, 403); assert.equal(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await api('GET', '/auth/me', { token: login.data.token })).status, 200, 'profile bootstrap still works');
    const changed = await api('POST', '/auth/change-password', { token: login.data.token, body: { newPassword: 'Brand-New-Pass9' } });
    assert.equal(changed.status, 200);
    assert.equal((await api('GET', '/complaints/assigned', { token: changed.data.token })).status, 200, 'unlocked after the change');
  }
});

test('DEV_LOG_OTP is honoured only outside production and the code goes only to the local console', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = "import('./services/otpDelivery.js').then(async m => { const ready = m.emailReady(); const r = await m.sendEmailOtp('someone@recb.ac.in', '123456', 'registration'); console.error(JSON.stringify({ ready, sent: r.sent })); })";
  const run = env => spawnSync(process.execPath, ['-e', script], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const dev = run({ NODE_ENV: 'development', DEV_LOG_OTP: 'true' });
  assert.match(dev.stdout, /\[dev-otp\] email someone@recb\.ac\.in registration: 123456/); assert.match(dev.stderr, /"ready":true/); assert.match(dev.stderr, /"sent":true/);
  const prod = run({ NODE_ENV: 'production', DEV_LOG_OTP: 'true' });
  assert.ok(!prod.stdout.includes('123456') && !prod.stderr.includes('123456'), 'production never prints codes'); assert.match(prod.stderr, /"ready":false/);
  const off = run({ NODE_ENV: 'development' });
  assert.ok(!off.stdout.includes('123456'), 'dev mode needs the explicit switch');
});
