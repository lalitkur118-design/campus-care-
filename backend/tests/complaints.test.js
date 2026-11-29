import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, resetOutbox, makeUser, imageForm, flushDeliveries, PNG } from './helpers.js';

let admin; let student; let student2; let faculty; let staffA; let staffB;
before(async () => {
  await start();
  [admin, student, student2, faculty, staffA, staffB] = [await makeUser('admin'), await makeUser('student'), await makeUser('student'), await makeUser('faculty'), await makeUser('staff'), await makeUser('staff')];
});
after(stop);

const body = (o = {}) => ({ category: 'Electricity', title: 'Fan not working', description: 'The ceiling fan in room 12 has stopped working.', location: 'Hostel A, 12', department: 'Electrical', priority: 'medium', ...o });
const create = (u, o) => api('POST', '/complaints', { token: u.token, form: imageForm(body(o), 0) });

test('create validates, issues sequential unique IDs, records history, no auto-assignment', async () => {
  assert.equal((await api('POST', '/complaints', { token: student.token, form: imageForm(body({ category: 'Nonsense' }), 0) })).status, 400);
  assert.equal((await api('POST', '/complaints', { token: student.token, form: imageForm(body({ title: 'x' }), 0) })).status, 400);
  const a = await create(student); const b = await create(faculty);
  assert.equal(a.status, 201);
  assert.match(a.data.complaint.complaintId, /^CC-\d{4}-\d{6}$/);
  assert.notEqual(a.data.complaint.complaintId, b.data.complaint.complaintId);
  assert.equal(a.data.complaint.status, 'SUBMITTED'); assert.equal(a.data.complaint.assignedTo, null);
  const ids = await Promise.all(Array.from({ length: 8 }, () => create(student)));
  assert.equal(new Set(ids.map(r => r.data.complaint.complaintId)).size, 8, 'concurrent IDs are unique');
  const d = await api('GET', `/complaints/${a.data.complaint._id}`, { token: student.token });
  assert.equal(d.data.history[0].action, 'created');
  assert.equal((await api('POST', '/complaints', { token: admin.token, form: imageForm(body(), 0) })).status, 403, 'admin cannot submit');
  assert.equal((await api('POST', '/complaints', { token: staffA.token, form: imageForm(body(), 0) })).status, 403);
});

test('image upload validation and authenticated file access', async () => {
  const ok = await api('POST', '/complaints', { token: student.token, form: imageForm(body(), 2) });
  assert.equal(ok.status, 201); assert.equal(ok.data.complaint.attachments.length, 2);
  const stored = ok.data.complaint.attachments[0];
  assert.match(stored.filename, /^[a-f0-9-]{36}\.png$/); assert.notEqual(stored.filename, 'pic.png');
  const id = ok.data.complaint._id;
  const own = await api('GET', `/complaints/${id}/files/${stored.filename}`, { token: student.token });
  assert.equal(own.status, 200); assert.equal(own.headers.get('content-type'), 'image/png');
  assert.equal((await api('GET', `/complaints/${id}/files/${stored.filename}`, { token: student2.token })).status, 403);
  assert.equal((await api('GET', `/complaints/${id}/files/${stored.filename}`)).status, 401);
  assert.equal((await api('GET', `/complaints/${id}/files/${stored.filename}`, { token: admin.token })).status, 200);
  assert.equal((await api('GET', `/complaints/${id}/files/..%2F..%2Fpackage.json`, { token: admin.token })).status, 400);
  // fake image: html content with image mimetype and .png name
  const fake = await api('POST', '/complaints', { token: student.token, form: imageForm(body(), 1, 'images', Buffer.from('<script>alert(1)</script>'.repeat(5)), 'image/png', 'evil.png') });
  assert.equal(fake.status, 400);
  assert.equal((await api('POST', '/complaints', { token: student.token, form: imageForm(body(), 5) })).status, 400, 'too many files');
  const big = await api('POST', '/complaints', { token: student.token, form: imageForm(body(), 1, 'images', Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)])) });
  assert.equal(big.status, 400); assert.match(big.data.message, /5 MB/);
});

test('users only see their own complaints; staff only assigned ones; admin sees all', async () => {
  const mine = await create(student); const theirs = await create(student2);
  const list = await api('GET', '/complaints/my?limit=100', { token: student.token });
  assert.ok(list.data.complaints.every(c => String(c.userId) === String(student.user._id)));
  assert.ok(!list.data.complaints.some(c => c._id === theirs.data.complaint._id));
  assert.equal((await api('GET', `/complaints/${theirs.data.complaint._id}`, { token: student.token })).status, 403);
  assert.equal((await api('GET', `/complaints/${theirs.data.complaint._id}/history`, { token: student.token })).status, 403);
  assert.equal((await api('GET', `/complaints/${mine.data.complaint._id}`, { token: staffA.token })).status, 403, 'unassigned staff blocked');
  assert.equal((await api('GET', '/complaints/admin', { token: student.token })).status, 403);
  assert.equal((await api('GET', '/complaints/admin', { token: staffA.token })).status, 403);
  assert.equal((await api('GET', '/complaints/my', { token: staffA.token })).status, 403);
  const all = await api('GET', '/complaints/admin?limit=100', { token: admin.token });
  assert.ok(all.data.pagination.total >= 2);
});

test('manual assignment, staff accept/reject, status flow, resolution evidence, reopen, feedback', async () => {
  resetOutbox();
  const c = (await create(student, { title: 'Water leakage in washroom' })).data.complaint; const id = c._id;
  assert.equal((await api('POST', `/complaints/${id}/assign`, { token: staffA.token, body: { staffId: String(staffA.staff._id) } })).status, 403, 'staff cannot assign');
  assert.equal((await api('POST', `/complaints/${id}/assign`, { token: admin.token, body: { staffId: 'nope' } })).status, 400);
  let r = await api('POST', `/complaints/${id}/assign`, { token: admin.token, body: { staffId: String(staffA.staff._id), remarks: 'Please check today' } });
  assert.equal(r.status, 200); assert.equal(r.data.complaint.status, 'ASSIGNED'); assert.equal(r.data.complaint.assignment.status, 'PENDING');

  // staff B cannot touch it; staff A cannot update before accepting
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffB.token, body: { status: 'IN_PROGRESS' } })).status, 403);
  assert.equal((await api('POST', `/complaints/${id}/respond`, { token: staffB.token, body: { action: 'accept' } })).status, 403);
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffA.token, body: { status: 'IN_PROGRESS' } })).status, 409);
  assert.equal((await api('POST', `/complaints/${id}/respond`, { token: staffA.token, body: { action: 'reject' } })).status, 400, 'reject needs a reason');

  r = await api('POST', `/complaints/${id}/respond`, { token: staffA.token, body: { action: 'reject', reason: 'Not my department' } });
  assert.equal(r.status, 200); assert.equal(r.data.complaint.status, 'UNDER_REVIEW'); assert.equal(r.data.complaint.assignedTo, null);
  assert.equal((await api('GET', `/complaints/${id}`, { token: staffA.token })).status, 403, 'rejecting staff loses access');

  await api('POST', `/complaints/${id}/assign`, { token: admin.token, body: { staffId: String(staffB.staff._id) } });
  assert.equal((await api('POST', `/complaints/${id}/respond`, { token: staffB.token, body: { action: 'accept' } })).data.complaint.status, 'ACCEPTED');
  assert.equal((await api('POST', `/complaints/${id}/respond`, { token: staffB.token, body: { action: 'accept' } })).status, 409, 'no double response');
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffB.token, body: { status: 'CLOSED' } })).status, 409, 'illegal transition');
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffB.token, body: { status: 'IN_PROGRESS' } })).status, 200);
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffB.token, body: { status: 'RESOLVED' } })).status, 400, 'needs notes');
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffB.token, body: { status: 'ON_HOLD', remarks: 'waiting for parts' } })).status, 200);
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: staffB.token, body: { status: 'IN_PROGRESS' } })).status, 200);

  r = await api('POST', `/complaints/${id}/resolution`, { token: staffB.token, form: imageForm({ notes: 'Replaced the pipe joint', markResolved: 'true' }, 1, 'evidence') });
  assert.equal(r.status, 200); assert.equal(r.data.complaint.status, 'RESOLVED'); assert.equal(r.data.complaint.resolutionEvidence.length, 1); assert.ok(r.data.complaint.resolvedAt);
  const ev = r.data.complaint.resolutionEvidence[0].filename;
  assert.equal((await api('GET', `/complaints/${id}/files/${ev}`, { token: student.token })).status, 200, 'owner can view evidence');

  assert.equal((await api('POST', `/complaints/${id}/feedback`, { token: student2.token, body: { rating: 5 } })).status, 403);
  assert.equal((await api('POST', `/complaints/${id}/feedback`, { token: student.token, body: { rating: 9 } })).status, 400);
  assert.equal((await api('POST', `/complaints/${id}/feedback`, { token: student.token, body: { rating: 4, comment: 'Quick fix' } })).status, 201);
  assert.equal((await api('POST', `/complaints/${id}/feedback`, { token: student.token, body: { rating: 5 } })).status, 409, 'one feedback only');

  assert.equal((await api('POST', `/complaints/${id}/reopen`, { token: student2.token, body: { reason: 'still leaking badly' } })).status, 403);
  r = await api('POST', `/complaints/${id}/reopen`, { token: student.token, body: { reason: 'Leak returned after two days' } });
  assert.equal(r.status, 200); assert.equal(r.data.complaint.status, 'REOPENED'); assert.equal(r.data.complaint.reopenCount, 1);
  assert.equal((await api('POST', `/complaints/${id}/reopen`, { token: student.token, body: { reason: 'again again again' } })).status, 409);

  const detail = await api('GET', `/complaints/${id}`, { token: student.token });
  const actions = detail.data.history.map(h => h.action);
  for (const a of ['created', 'assigned', 'assignment_rejected', 'assignment_accepted', 'status_change', 'resolution_added', 'feedback_submitted', 'reopened']) assert.ok(actions.includes(a), `history has ${a}`);
  assert.ok(detail.data.history.some(h => h.action === 'assigned' && h.toAssignedTo === staffA.user.name));

  await flushDeliveries();
  const stats = await api('GET', '/complaints/assigned/stats', { token: staffB.token });
  assert.equal(stats.status, 200);
});

test('admin status rules: reject needs reason, cannot assign finished complaints', async () => {
  const id = (await create(student)).data.complaint._id;
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: admin.token, body: { status: 'REJECTED' } })).status, 400);
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: admin.token, body: { status: 'UNDER_REVIEW' } })).status, 200);
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: admin.token, body: { status: 'REJECTED', remarks: 'Duplicate' } })).status, 200);
  assert.equal((await api('POST', `/complaints/${id}/assign`, { token: admin.token, body: { staffId: String(staffA.staff._id) } })).status, 409);
  assert.equal((await api('PUT', `/complaints/${id}/status`, { token: admin.token, body: { status: 'BOGUS' } })).status, 400);
});

test('pagination, filtering and search', async () => {
  const marker = `zebra${Date.now()}`;
  for (let i = 0; i < 3; i += 1) await create(faculty, { title: `Projector ${marker} ${i}`, category: 'Classroom', priority: 'high' });
  let r = await api('GET', `/complaints/admin?q=${marker}&limit=2&page=1`, { token: admin.token });
  assert.equal(r.data.complaints.length, 2); assert.equal(r.data.pagination.total, 3); assert.equal(r.data.pagination.pages, 2);
  r = await api('GET', `/complaints/admin?q=${marker}&limit=2&page=2`, { token: admin.token }); assert.equal(r.data.complaints.length, 1);
  r = await api('GET', `/complaints/admin?q=${marker}&category=Classroom&priority=high&status=SUBMITTED`, { token: admin.token }); assert.equal(r.data.pagination.total, 3);
  r = await api('GET', `/complaints/admin?q=${marker}&category=Mess`, { token: admin.token }); assert.equal(r.data.pagination.total, 0);
  r = await api('GET', '/complaints/admin?q=.*(a+)+$', { token: admin.token }); assert.equal(r.status, 200, 'regex input is escaped');
  assert.equal((await api('GET', '/complaints/admin?limit=100000', { token: admin.token })).data.pagination.limit, 100);
});

test('overdue complaints and dashboard stats use real data', async () => {
  const id = (await create(student)).data.complaint._id;
  await models.Complaint.updateOne({ _id: id }, { dueAt: new Date(Date.now() - 86400000) });
  const od = await api('GET', '/complaints/admin?overdue=true', { token: admin.token });
  assert.ok(od.data.complaints.some(c => c._id === id));
  const stats = await api('GET', '/admin/stats', { token: admin.token });
  assert.ok(stats.data.complaints.total > 5 && stats.data.complaints.overdue >= 1 && stats.data.students >= 2 && stats.data.staff >= 2);
  const mine = await api('GET', '/complaints/my/stats', { token: student.token });
  assert.equal(mine.data.total, await models.Complaint.countDocuments({ userId: student.user._id }));
  const an = await api('GET', '/admin/analytics', { token: admin.token });
  assert.ok(an.data.byCategory.length && an.data.dailyLast30Days.length);
  const csv = await api('GET', '/admin/reports/complaints.csv', { token: admin.token });
  assert.match(csv.headers.get('content-type'), /text\/csv/); assert.match(csv.data, /Complaint ID/);
  assert.equal((await api('GET', '/admin/reports/complaints.csv', { token: student.token })).status, 403);
});
