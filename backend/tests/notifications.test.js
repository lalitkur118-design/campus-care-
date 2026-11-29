import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, outbox, resetOutbox, makeUser, imageForm, flushDeliveries } from './helpers.js';
import { createNotification, notifyUser, retryFailedDeliveries, attemptDelivery } from '../services/notificationService.js';

let admin; let student; let staff;
before(async () => { await start(); [admin, student, staff] = [await makeUser('admin'), await makeUser('student'), await makeUser('staff')]; });
after(stop);

const complaintBody = { category: 'Mess', title: 'Food quality is poor', description: 'The dal served at dinner was cold and stale.', location: 'Mess hall', department: 'Mess', priority: 'low' };
const create = () => api('POST', '/complaints', { token: student.token, form: imageForm(complaintBody, 0) });

test('submission notifies requester and admins on all three channels with delivery records', async () => {
  resetOutbox();
  const c = (await create()).data.complaint; await flushDeliveries();
  const mine = await models.Notification.find({ userId: student.user._id, complaintId: c._id });
  assert.equal(mine.length, 1); assert.equal(mine[0].type, 'submitted'); assert.equal(mine[0].emailSent, true); assert.equal(mine[0].smsSent, true);
  assert.ok(outbox.emails.some(m => m.to === student.user.email && m.text.includes(`/?complaint=${c._id}`)), 'email links to complaint');
  assert.ok(outbox.sms.some(m => m.to === student.user.mobile));
  const deliveries = await models.NotificationDelivery.find({ notificationId: mine[0]._id });
  assert.deepEqual(deliveries.map(d => d.channel).sort(), ['email', 'sms']); assert.ok(deliveries.every(d => d.status === 'ACCEPTED' && d.attempts === 1 && d.acceptedAt));
  assert.ok(await models.Notification.exists({ userId: admin.user._id, complaintId: c._id }), 'admin notified');
});

test('assignment and status changes notify the right people; click target is the complaint', async () => {
  resetOutbox();
  const c = (await create()).data.complaint;
  await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } });
  await api('POST', `/complaints/${c._id}/respond`, { token: staff.token, body: { action: 'accept' } });
  await api('PUT', `/complaints/${c._id}/status`, { token: staff.token, body: { status: 'IN_PROGRESS' } });
  await api('POST', `/complaints/${c._id}/resolution`, { token: staff.token, form: imageForm({ notes: 'Menu corrected', markResolved: 'true' }, 0, 'evidence') });
  await flushDeliveries();
  const staffTypes = (await models.Notification.find({ userId: staff.user._id, complaintId: c._id })).map(n => n.type); assert.ok(staffTypes.includes('assigned'));
  const studentTypes = (await models.Notification.find({ userId: student.user._id, complaintId: c._id })).map(n => n.type);
  for (const t of ['submitted', 'assigned', 'status_change', 'resolved']) assert.ok(studentTypes.includes(t), `requester got ${t}`);
  const adminTypes = (await models.Notification.find({ userId: admin.user._id, complaintId: c._id })).map(n => n.type);
  assert.ok(adminTypes.includes('assignment_accepted'));
  const list = await api('GET', '/notifications', { token: student.token });
  assert.ok(list.data.notifications[0].complaintId, 'notification carries complaint id for click-through');
  assert.equal(list.data.pagination.page, 1);
});

test('failures never break the operation; failed deliveries are tracked and retried', async () => {
  resetOutbox(); outbox.failEmail = true; outbox.failSms = true;
  const res = await create(); assert.equal(res.status, 201, 'complaint still created');
  await flushDeliveries();
  const failed = await models.NotificationDelivery.find({ status: 'FAILED', userId: student.user._id });
  assert.equal(failed.length, 2); assert.ok(failed.every(d => d.attempts === 1 && /down/.test(d.lastError) && d.nextRetryAt));
  assert.equal((await models.Notification.findOne({ userId: student.user._id, emailSent: false, smsSent: false }))?.emailError.includes('smtp down'), true);
  const view = await api('GET', '/notifications', { token: student.token });
  assert.equal(view.data.notifications.some(n => n.emailError !== undefined), false, 'error text not exposed to users');
  // not due yet -> scheduled retry does nothing; admin forced retry works once providers recover
  assert.equal((await retryFailedDeliveries()).attempted, 0);
  outbox.failEmail = false; outbox.failSms = false;
  assert.equal((await api('POST', '/admin/notification-deliveries/retry', { token: student.token })).status, 403);
  const retry = await api('POST', '/admin/notification-deliveries/retry', { token: admin.token });
  assert.ok(retry.data.sent >= 2);
  assert.equal(await models.NotificationDelivery.countDocuments({ status: 'FAILED' }), 0);
  const n = await models.Notification.findOne({ userId: student.user._id }).sort({ createdAt: -1 }); assert.equal(n.emailSent && n.smsSent, true);
  const listing = await api('GET', '/admin/notification-deliveries?status=ACCEPTED', { token: admin.token });
  assert.ok(listing.data.deliveries.length > 0); assert.equal(listing.data.deliveries[0].body, undefined);
});

test('retries stop after the maximum number of attempts', async () => {
  resetOutbox(); outbox.failEmail = true;
  await notifyUser(student.user, { type: 'info', title: 'Hello', message: 'Retry cap test', suffix: 'cap' }); await flushDeliveries();
  const d = await models.NotificationDelivery.findOne({ channel: 'email', eventKey: /info.*cap/ });
  for (let i = 0; i < 6; i += 1) await attemptDelivery(await models.NotificationDelivery.findById(d._id), { force: true });
  const final = await models.NotificationDelivery.findById(d._id);
  assert.equal(final.status, 'PERMANENTLY_FAILED'); assert.equal(final.errorKind, 'exhausted'); assert.equal(final.nextRetryAt, null);
  const before = final.attempts; await retryFailedDeliveries({ force: true });
  assert.equal((await models.NotificationDelivery.findById(d._id)).attempts, before);
});

test('duplicate events do not create duplicate notifications or messages', async () => {
  resetOutbox();
  const args = { type: 'info', title: 'Once', message: 'Only once', suffix: 'dup1' };
  await Promise.all([notifyUser(student.user, args), notifyUser(student.user, args), notifyUser(student.user, args)]); await flushDeliveries();
  assert.equal(await models.Notification.countDocuments({ eventId: new RegExp('dup1') }), 1);
  assert.equal(outbox.emails.filter(m => m.subject === 'Once').length, 1);
  assert.equal(outbox.sms.filter(m => m.body.includes('Only once')).length, 1);
  const a = await createNotification({ userId: student.user._id, type: 'x', title: 't', message: 'm', eventId: 'fixed-event' });
  const b = await createNotification({ userId: student.user._id, type: 'x', title: 't', message: 'm', eventId: 'fixed-event' });
  assert.equal(a.created, true); assert.equal(b.created, false);
});

test('email content is HTML-escaped', async () => {
  resetOutbox();
  await notifyUser(student.user, { type: 'info', title: 'Test', message: '<img src=x onerror=alert(1)>', suffix: 'xss' }); await flushDeliveries();
  const mail = outbox.emails.find(m => m.subject === 'Test');
  assert.ok(!mail.html.includes('<img'), 'no raw tags'); assert.ok(mail.html.includes('&lt;img'));
});

test('read / read-all / unread count / delete are scoped to the owner', async () => {
  const other = await makeUser('student');
  await notifyUser(student.user, { type: 'info', title: 'A', message: 'a', suffix: 'r1' }); await notifyUser(student.user, { type: 'info', title: 'B', message: 'b', suffix: 'r2' });
  await notifyUser(other.user, { type: 'info', title: 'C', message: 'c', suffix: 'r3' }); await flushDeliveries();
  const before = (await api('GET', '/notifications/unread-count', { token: student.token })).data.count; assert.ok(before >= 2);
  const first = (await api('GET', '/notifications?unread=true', { token: student.token })).data.notifications[0];
  assert.equal((await api('PATCH', `/notifications/${first._id}/read`, { token: other.token })).status, 404, 'cannot read others');
  assert.equal((await api('PATCH', `/notifications/${first._id}/read`, { token: student.token })).status, 200);
  assert.equal((await api('GET', '/notifications/unread-count', { token: student.token })).data.count, before - 1);
  assert.equal((await api('PATCH', '/notifications/read-all', { token: student.token })).status, 200);
  assert.equal((await api('GET', '/notifications/unread-count', { token: student.token })).data.count, 0);
  assert.equal((await api('GET', '/notifications/unread-count', { token: other.token })).data.count, 1, 'other user untouched');
  assert.equal((await api('DELETE', `/notifications/${first._id}`, { token: other.token })).status, 404);
});
