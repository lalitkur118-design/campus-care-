import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start, stop, models, outbox, resetOutbox, makeUser, flushDeliveries, rawFetch } from './helpers.js';
import { twilioSignatureValid } from '../routes/webhookRoutes.js';
import { setSmsProvider } from '../services/smsService.js';
import { claimDelivery, attemptDelivery, retryFailedDeliveries, reapExhaustedLeases, applyProviderStatus, startRetryWorker, stopRetryWorker, backoffMs, MAX_DELIVERY_ATTEMPTS } from '../services/notificationService.js';

const { NotificationDelivery: D } = models;
let student; let n = 0;
before(async () => { await start(); student = await makeUser('student'); });
after(async () => { stopRetryWorker(); await stop(); });
beforeEach(() => resetOutbox());

const make = (channel = 'email', over = {}) => { n += 1; return D.create({ eventKey: `rel:${n}:${channel}`, userId: student.user._id, channel, to: channel === 'email' ? student.user.email : student.user.mobile, subject: 'Subject', body: `Body ${n}`, ...over }); };
const reload = d => D.findById(d._id);
const past = ms => new Date(Date.now() - ms);

test('two workers racing for one delivery: exactly one wins and the message is sent once', async () => {
  const d = await make();
  const claims = await Promise.all(Array.from({ length: 8 }, () => claimDelivery(d._id)));
  assert.equal(claims.filter(Boolean).length, 1, 'only one claim succeeds');
  const e = await make();
  const results = await Promise.all(Array.from({ length: 6 }, () => attemptDelivery(e)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(outbox.emails.length, 1, 'one email despite six concurrent workers');
  const done = await reload(e); assert.equal(done.status, 'ACCEPTED'); assert.equal(done.attempts, 1); assert.equal(done.leaseToken, '');
});

test('cross-process claim atomicity (needs a real MongoDB: set TEST_MONGODB_URI)', { skip: process.env.TEST_MONGODB_URI ? false : 'FerretDB (SQLite) does not guarantee atomic concurrent conditional updates; run this against real MongoDB/Atlas' }, async () => {
  const d = await make();
  const claims = await Promise.all(Array.from({ length: 16 }, () => claimDelivery(d._id, { lock: false })));
  assert.equal(claims.filter(Boolean).length, 1, 'the database alone must guarantee a single winner');
});

test('a live lease blocks other workers; a crashed worker is recovered after the lease expires', async () => {
  const d = await make('email', { status: 'PROCESSING', attempts: 1, leaseOwner: 'dead-worker', leaseToken: 'x', leaseExpiresAt: new Date(Date.now() + 60000) });
  assert.equal(await claimDelivery(d._id), null, 'lease still valid');
  assert.equal((await retryFailedDeliveries()).attempted, 0);
  await D.updateOne({ _id: d._id }, { leaseExpiresAt: past(1000) }); // the worker died; its lease runs out
  const swept = await retryFailedDeliveries();
  assert.equal(swept.attempted, 1); assert.equal(swept.sent, 1);
  const done = await reload(d); assert.equal(done.status, 'ACCEPTED'); assert.equal(done.attempts, 2, 'the crashed attempt still counted');
  assert.equal(outbox.emails.length, 1);
});

test('a worker that outlives its lease cannot overwrite the new owner\'s result', async () => {
  const d = await make();
  const { setEmailProvider } = await import('../services/emailService.js');
  let release; const gate = new Promise(r => { release = r; });
  setEmailProvider(async () => { await gate; return { messageId: 'slow' }; });
  const slow = attemptDelivery(d);                         // worker A claims and hangs in the provider
  await new Promise(r => setTimeout(r, 150));
  await D.updateOne({ _id: d._id }, { leaseExpiresAt: past(1000) }); // lease expires
  setEmailProvider(async msg => { outbox.emails.push(msg); return { messageId: 'fast' }; });
  const second = await attemptDelivery(d);                 // worker B takes over and finishes
  assert.equal(second.providerMessageId, 'fast');
  release(); await slow;                                   // A wakes up late
  const final = await reload(d); assert.equal(final.providerMessageId, 'fast', "A's late result is discarded");
  setEmailProvider(async msg => { if (outbox.failEmail) throw new Error('smtp down'); outbox.emails.push(msg); return { messageId: `m${outbox.emails.length}` }; });
});

test('a crash on the final allowed attempt is closed out instead of looping forever', async () => {
  const d = await make('email', { status: 'PROCESSING', attempts: MAX_DELIVERY_ATTEMPTS, leaseOwner: 'dead', leaseToken: 'x', leaseExpiresAt: past(1000) });
  assert.equal(await claimDelivery(d._id), null);
  assert.equal(await reapExhaustedLeases(), 1);
  const done = await reload(d); assert.equal(done.status, 'PERMANENTLY_FAILED'); assert.equal(done.errorKind, 'crashed');
  assert.equal(await reapExhaustedLeases(), 0, 'idempotent');
});

test('temporary SMTP failure is retried with backoff and then succeeds', async () => {
  const d = await make(); outbox.failEmail = true;
  const first = await attemptDelivery(d);
  assert.equal(first.status, 'FAILED'); assert.equal(first.errorKind, 'transient'); assert.match(first.lastError, /smtp down/);
  assert.ok(first.nextRetryAt > new Date(), 'scheduled in the future');
  assert.equal((await retryFailedDeliveries()).attempted, 0, 'not due yet');
  outbox.failEmail = false; await D.updateOne({ _id: d._id }, { nextRetryAt: past(1000) });
  assert.equal((await retryFailedDeliveries()).sent, 1);
  const done = await reload(d); assert.equal(done.status, 'ACCEPTED'); assert.equal(done.attempts, 2); assert.equal(done.lastError, '');
});

test('Twilio API failures: 5xx/429 retried, 4xx permanent, accepted ≠ delivered', async () => {
  const realFetch = global.fetch; setSmsProvider(null);
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM: '+15550000000' });
  const reply = (status, body) => { global.fetch = async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); };
  try {
    reply(503, { message: 'unavailable' });
    let d = await make('sms'); let r = await attemptDelivery(d);
    assert.equal(r.status, 'FAILED'); assert.equal(r.errorKind, 'transient');
    reply(429, { message: 'slow down' }); d = await make('sms'); r = await attemptDelivery(d); assert.equal(r.status, 'FAILED');
    reply(400, { message: 'Invalid To number' }); d = await make('sms'); r = await attemptDelivery(d);
    assert.equal(r.status, 'PERMANENTLY_FAILED'); assert.equal(r.errorKind, 'permanent'); assert.equal(r.attempts, 1, 'no pointless retries');
    reply(201, { sid: 'SM123', status: 'queued' }); d = await make('sms'); r = await attemptDelivery(d);
    assert.equal(r.status, 'ACCEPTED', 'provider accepted, carrier delivery unknown'); assert.equal(r.providerMessageId, 'SM123'); assert.equal(r.deliveredAt, null);
    await applyProviderStatus('SM123', 'sent'); assert.equal((await reload(d)).status, 'ACCEPTED');
    await applyProviderStatus('SM123', 'delivered'); assert.equal((await reload(d)).status, 'DELIVERED');
    await applyProviderStatus('SM123', 'queued'); assert.equal((await reload(d)).status, 'DELIVERED', 'late/out-of-order callback never moves it backwards');
    reply(201, { sid: 'SM999' }); const f = await attemptDelivery(await make('sms')); await applyProviderStatus('SM999', 'undelivered');
    assert.equal((await reload(f)).status, 'PERMANENTLY_FAILED', 'carrier failure is reported honestly');
  } finally { global.fetch = realFetch; for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM']) delete process.env[k]; setSmsProvider(async msg => { if (outbox.failSms) throw new Error('twilio down'); outbox.sms.push(msg); return { sid: `s${outbox.sms.length}` }; }); }
});

test('retry exhaustion ends in PERMANENTLY_FAILED and never blocks other deliveries', async () => {
  outbox.failEmail = true;
  const bad = await make('email'); const good = await make('sms');
  let r;
  for (let i = 0; i < MAX_DELIVERY_ATTEMPTS; i += 1) { r = await attemptDelivery(bad, { force: true }); }
  assert.equal(r.status, 'PERMANENTLY_FAILED'); assert.equal(r.errorKind, 'exhausted'); assert.equal(r.attempts, MAX_DELIVERY_ATTEMPTS); assert.equal(r.nextRetryAt, null);
  assert.equal(await attemptDelivery(bad, { force: true }), null, 'no further attempts');
  const swept = await retryFailedDeliveries({ force: true });
  assert.ok(swept.sent >= 1, 'the healthy SMS still went out'); assert.equal((await reload(good)).status, 'ACCEPTED');
  assert.equal((await reload(bad)).attempts, MAX_DELIVERY_ATTEMPTS);
});

test('worker restart: stale QUEUED and expired PROCESSING rows are picked up by the new worker', async () => {
  const queued = await make('email'); await D.collection.updateOne({ _id: queued._id }, { $set: { createdAt: past(5 * 60000) } });
  const orphan = await make('sms', { status: 'PROCESSING', attempts: 1, leaseOwner: 'old-process', leaseToken: 'x', leaseExpiresAt: past(1000) });
  const fresh = await make('email'); // a brand-new QUEUED row belongs to its own request: the sweep leaves it alone
  startRetryWorker(60000);
  for (let i = 0; i < 40 && (await reload(queued)).status !== 'ACCEPTED'; i += 1) await new Promise(r => setTimeout(r, 100));
  await flushDeliveries(); stopRetryWorker();
  assert.equal((await reload(queued)).status, 'ACCEPTED'); assert.equal((await reload(orphan)).status, 'ACCEPTED');
  assert.equal((await reload(fresh)).status, 'QUEUED');
});

test('idempotency key: the same event and channel can only be stored once', async () => {
  await make('email', { eventKey: 'same-event:email' });
  await assert.rejects(make('email', { eventKey: 'same-event:email' }), /E11000|duplicate/i);
});

test('backoff grows exponentially with jitter and is capped', () => {
  assert.ok(backoffMs(1, () => 0) >= 60000 && backoffMs(1, () => 1) <= 120000);
  assert.ok(backoffMs(2, () => 0) < backoffMs(4, () => 0));
  assert.ok(backoffMs(30, () => 1) <= 3600000);
  assert.notEqual(backoffMs(3, () => 0.1), backoffMs(3, () => 0.9), 'jitter spreads retries out');
});

/* ── Twilio status webhook ─────────────────────────────────────────── */
test('Twilio webhook: signature must match; a valid callback moves ACCEPTED → DELIVERED once', async () => {
  const url = 'https://api.example.test/api/webhooks/twilio/status'; const token = 'tok_test_secret';
  Object.assign(process.env, { TWILIO_STATUS_CALLBACK_URL: url, TWILIO_AUTH_TOKEN: token });
  try {
    const d = await D.create({ eventKey: `wh:${Date.now()}`, channel: 'sms', to: '+919999999999', body: 'x', status: 'ACCEPTED', providerMessageId: 'SMwebhook0001' });
    const params = { MessageSid: 'SMwebhook0001', MessageStatus: 'delivered' };
    const sign = p => crypto.createHmac('sha1', token).update(url + Object.keys(p).sort().map(k => k + p[k]).join('')).digest('base64');
    assert.equal(twilioSignatureValid({ url, params, signature: sign(params), authToken: token }), true);
    const post = (p, sig) => rawFetch('/webhooks/twilio/status', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': sig }, body: new URLSearchParams(p).toString() });
    assert.equal((await post(params, 'forged')).status, 403);
    assert.equal((await D.findById(d._id)).status, 'ACCEPTED', 'a forged callback changes nothing');
    assert.equal((await post(params, sign(params))).status, 204);
    const after = await D.findById(d._id); assert.equal(after.status, 'DELIVERED'); assert.ok(after.deliveredAt);
  } finally { delete process.env.TWILIO_STATUS_CALLBACK_URL; delete process.env.TWILIO_AUTH_TOKEN; }
  assert.equal((await rawFetch('/webhooks/twilio/status', { method: 'POST' })).status, 404, 'route is off when no callback URL is configured');
});
