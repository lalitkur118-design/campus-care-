import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { start, stop, api, rawFetch, models, makeUser, imageForm, runMigrations } from './helpers.js';
import { makeLimiter } from '../lib/limiters.js';

let admin; let student; let staff;
before(async () => { await start(); [admin, student, staff] = [await makeUser('admin'), await makeUser('student'), await makeUser('staff')]; });
after(stop);

test('every protected route rejects anonymous requests', async () => {
  const routes = [['GET', '/auth/me'], ['GET', '/complaints/my'], ['GET', '/complaints/admin'], ['POST', '/complaints'], ['GET', '/notifications'], ['GET', '/admin/stats'], ['GET', '/admin/users'], ['GET', '/admin/staff'], ['GET', '/admin/registrations'], ['GET', '/admin/audit-logs'], ['GET', '/departments']];
  for (const [m, p] of routes) assert.equal((await api(m, p)).status, 401, `${m} ${p}`);
  assert.equal((await api('GET', '/auth/me', { token: 'garbage' })).status, 401);
});

test('role matrix for admin endpoints', async () => {
  for (const p of ['/admin/stats', '/admin/analytics', '/admin/users', '/admin/staff', '/admin/registrations', '/admin/audit-logs', '/admin/notification-deliveries']) {
    assert.equal((await api('GET', p, { token: student.token })).status, 403, `student ${p}`);
    assert.equal((await api('GET', p, { token: staff.token })).status, 403, `staff ${p}`);
    assert.equal((await api('GET', p, { token: admin.token })).status, 200, `admin ${p}`);
  }
  assert.equal((await api('POST', '/admin/staff', { token: student.token, body: { name: 'x', email: 'x@y.com' } })).status, 403);
});

test('NoSQL operator injection is blocked', async () => {
  assert.equal((await api('POST', '/auth/login', { body: { identifier: { $ne: '' }, password: { $ne: '' } } })).status, 400);
  assert.equal((await api('POST', '/auth/login', { body: { identifier: 'abc', password: 'x', extra: { $gt: '' } } })).status, 400);
  assert.equal((await api('POST', '/auth/forgot-password', { body: { identifier: { $regex: '.*' } } })).status, 400);
  const r = await api('GET', '/complaints/admin?status[$ne]=CLOSED&category[$regex]=.', { token: admin.token });
  assert.equal(r.status, 200);
  assert.equal((await api('GET', '/complaints/not-an-id', { token: admin.token })).status, 400);
});

test('secrets never leak in responses', async () => {
  const me = await api('GET', '/auth/me', { token: student.token });
  const users = await api('GET', '/admin/users', { token: admin.token });
  const blob = JSON.stringify([me.data, users.data]);
  assert.ok(!/\$2[aby]\$/.test(blob), 'no bcrypt hashes'); assert.ok(!/passwordReset|failedLogins|lockUntil/.test(blob));
  const created = await api('POST', '/admin/staff', { token: admin.token, body: { name: 'New Staff', email: 'new.staff@recb.ac.in', department: 'Electrical' } });
  assert.equal(created.status, 201); assert.ok(created.data.credentials.temporaryPassword.length >= 8);
  const sUser = await models.User.findOne({ email: 'new.staff@recb.ac.in' }); assert.equal(String(created.data.staff.userId), String(sUser._id), 'staff linked to user');
  const login = await api('POST', '/auth/login', { body: { identifier: 'new.staff', password: created.data.credentials.temporaryPassword } });
  assert.equal(login.status, 200); assert.equal(login.data.user.isFirstLogin, true);
});

test('staff and user removal is soft: data is preserved, active work blocks removal', async () => {
  const w = await makeUser('staff');
  const c = (await api('POST', '/complaints', { token: student.token, form: imageForm({ category: 'Maintenance', title: 'Broken window', description: 'Window glass is broken in lab 2.' }, 0) })).data.complaint;
  await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(w.staff._id) } });
  assert.equal((await api('DELETE', `/admin/staff/${w.staff._id}`, { token: admin.token })).status, 400);
  assert.equal((await api('PATCH', `/admin/staff/${w.staff._id}/status`, { token: admin.token, body: { isActive: false } })).status, 400);
  await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } });
  assert.equal((await api('DELETE', `/admin/staff/${w.staff._id}`, { token: admin.token })).status, 200);
  const kept = await models.Staff.findById(w.staff._id); assert.ok(kept && kept.removedAt && !kept.isActive);
  assert.equal((await api('GET', '/auth/me', { token: w.token })).status, 401, 'removed staff session ends');
  assert.equal((await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(w.staff._id) } })).status, 400);
  const u = await makeUser('student'); assert.equal((await api('DELETE', `/admin/users/${u.user._id}`, { token: admin.token })).status, 200);
  assert.ok(await models.User.findById(u.user._id), 'user document kept');
  assert.equal((await api('DELETE', `/admin/users/${admin.user._id}`, { token: admin.token })).status, 400, 'cannot remove self/admin');
  assert.equal((await api('PUT', `/admin/users/${student.user._id}`, { token: admin.token, body: { role: 'admin' } })).status, 400, 'validator blocks admin role');
});

test('audit log records sensitive actions', async () => {
  const logs = await api('GET', '/admin/audit-logs?limit=100', { token: admin.token });
  const actions = new Set(logs.data.logs.map(l => l.action));
  for (const a of ['login', 'staff_created', 'complaint_assigned', 'staff_removed', 'user_removed']) assert.ok(actions.has(a), a);
  assert.ok(logs.data.logs.every(l => !JSON.stringify(l).includes('Passw0rd')));
});



test('migration converts legacy data without losing anything and is idempotent', async () => {
  const col = models.Complaint.collection;
  const u = student.user._id;
  await col.insertMany([
    { complaintId: 'CC-OLD-1', userId: u, category: 'Water', title: 'Old water', description: 'legacy', status: 'Pending', priority: 'high', createdAt: new Date('2025-01-01'), updatedAt: new Date() },
    { complaintId: 'CC-OLD-2', userId: u, category: 'Cleanliness', title: 'Old clean', description: 'legacy', status: 'In Progress', priority: 'low', assignedTo: staff.staff._id, assignedStaffName: 'S', createdAt: new Date('2025-01-02'), updatedAt: new Date() },
    { complaintId: 'CC-OLD-3', userId: u, category: 'Mess', title: 'Old assigned', description: 'legacy', status: 'Assigned', priority: 'medium', assignedTo: staff.staff._id, createdAt: new Date('2025-01-03'), updatedAt: new Date() }
  ]);
  const legacyStaff = await models.Staff.collection.insertOne({ name: 'Legacy', email: staff.user.email.replace('staff', 'legacy'), isActive: true, createdAt: new Date(), updatedAt: new Date() });
  await models.User.create({ name: 'Legacy', collegeId: 'LEG-1', email: staff.user.email.replace('staff', 'legacy'), username: 'legacystaff', role: 'staff', password: 'x' });
  const before = await models.Complaint.countDocuments();
  await runMigrations(() => {}); await runMigrations(() => {});
  assert.equal(await models.Complaint.countDocuments(), before, 'nothing deleted');
  const [a, b, c] = await Promise.all(['CC-OLD-1', 'CC-OLD-2', 'CC-OLD-3'].map(id => models.Complaint.findOne({ complaintId: id })));
  assert.equal(a.status, 'SUBMITTED'); assert.equal(a.category, 'Water supply'); assert.ok(a.dueAt);
  assert.equal(b.status, 'IN_PROGRESS'); assert.equal(b.category, 'Cleaning'); assert.equal(b.assignment.status, 'ACCEPTED');
  assert.equal(c.status, 'ACCEPTED');
  assert.ok((await models.Staff.findById(legacyStaff.insertedId)).userId, 'legacy staff linked to user by email');
  assert.ok(await models.Department.countDocuments() > 0);
  // the legacy complaint is still readable via the API by its owner
  assert.equal((await api('GET', `/complaints/${a._id}`, { token: student.token })).status, 200);
});

test('rate limiter blocks bursts; CORS allowlist; helmet headers', async () => {
  const app = express(); app.use(makeLimiter({ windowMs: 60000, limit: 2 })); app.get('/x', (q, s) => s.json({ ok: 1 }));
  process.env.RATE_LIMIT_DISABLED = 'false';
  const srv = app.listen(0); const url = `http://127.0.0.1:${srv.address().port}/x`;
  const codes = []; for (let i = 0; i < 4; i += 1) codes.push((await fetch(url)).status);
  srv.close(); process.env.RATE_LIMIT_DISABLED = 'true';
  assert.deepEqual(codes, [200, 200, 429, 429]);
  const evil = await rawFetch('/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.status, 403, 'unlisted origin rejected');
  const good = await rawFetch('/health', { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(good.status, 200); assert.equal(good.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const viteFallback = await rawFetch('/health', { headers: { Origin: 'http://localhost:5174' } });
  assert.equal(viteFallback.status, 200); assert.equal(viteFallback.headers.get('access-control-allow-origin'), 'http://localhost:5174');
  const health = await api('GET', '/health'); assert.equal(health.status, 200); assert.ok(health.headers.get('x-content-type-options'));
});
