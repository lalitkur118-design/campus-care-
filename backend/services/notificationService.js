import Notification from '../models/Notification.js';
import NotificationDelivery from '../models/NotificationDelivery.js';
import User from '../models/User.js';
import { sendEmail, renderEmail } from './emailService.js';
import { sendSms } from './smsService.js';

import os from 'node:os';
import crypto from 'node:crypto';
import { logger } from '../lib/logger.js';
import { metrics } from '../lib/metrics.js';
import { isDuplicateKey } from '../lib/duplicate.js';

export const MAX_DELIVERY_ATTEMPTS = Number(process.env.DELIVERY_MAX_ATTEMPTS || 5);
export const leaseMs = () => Number(process.env.DELIVERY_LEASE_MS || 2 * 60 * 1000);
const WORKER_ID = `${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;
const inflight = new Set();
function track(promise) { inflight.add(promise); promise.finally(() => inflight.delete(promise)); return promise; }
// Lets tests (and graceful shutdown) wait for background email/SMS attempts.
export const flushDeliveries = () => Promise.allSettled([...inflight]);

export function clientBase() { return (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, ''); }
export const complaintLink = complaint => `${clientBase()}/?complaint=${complaint._id}`;

/** Exponential backoff with "equal jitter": between 50% and 100% of min(1h, 60s·2^attempts). Jitter stops a recovering provider being hit in lockstep. */
export function backoffMs(attempts, random = Math.random) {
  const ceiling = Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** attempts);
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

/* ── Delivery (email / SMS) with tracking ───────────────────────────── */

// Updates to one notification's flags are serialized in-process, so the email and SMS attempts for the same
// notification never write the same document at the same instant (some MongoDB-compatible servers lose such updates).
const flagLocks = new Map();
function syncNotificationFlags(delivery) {
  if (!delivery.notificationId) return Promise.resolve();
  const key = String(delivery.notificationId);
  const run = (flagLocks.get(key) || Promise.resolve()).catch(() => {}).then(() => writeFlags(delivery));
  flagLocks.set(key, run);
  run.finally(() => { if (flagLocks.get(key) === run) flagLocks.delete(key); });
  return run;
}
async function writeFlags(delivery) {
  const sent = ['ACCEPTED', 'DELIVERED'].includes(delivery.status);
  const update = delivery.channel === 'email' ? { emailSent: sent, emailError: sent ? '' : delivery.lastError } : { smsSent: sent, smsError: sent ? '' : delivery.lastError };
  await Notification.updateOne({ _id: delivery.notificationId }, update);
}

/**
 * Atomically lease one delivery. Exactly one worker (on any instance) can win: the update only matches a delivery that is
 * QUEUED, FAILED and due, or PROCESSING with an expired lease (its worker crashed). The attempt is counted at claim time,
 * so a worker that dies mid-send still consumes an attempt and the retry loop always terminates.
 */
const claimLocks = new Map();
/** In-process guard: claims on one delivery are queued, so two workers in the SAME process can never both win, even on servers
 *  whose conditional updates are not strictly atomic. Across processes the guarantee is MongoDB's atomic single-document update. */
export function claimDelivery(id, options = {}) {
  if (options.lock === false) return claimOnce(id, options);
  const key = String(id);
  const run = (claimLocks.get(key) || Promise.resolve()).then(() => claimOnce(id, options));
  const tail = run.catch(() => {});
  claimLocks.set(key, tail);
  tail.finally(() => { if (claimLocks.get(key) === tail) claimLocks.delete(key); });
  return run;
}

async function claimOnce(id, { force = false } = {}) {
  const now = new Date();
  const token = crypto.randomUUID();
  const failedClause = force ? { status: 'FAILED' } : { status: 'FAILED', nextRetryAt: { $lte: now } };
  // A single conditional updateOne is the atomic step (it is the same guarantee on every MongoDB-compatible server);
  // the unique per-claim token then identifies "my" claim when the document is read back.
  const res = await NotificationDelivery.updateOne(
    { _id: id, attempts: { $lt: MAX_DELIVERY_ATTEMPTS }, $or: [{ status: 'QUEUED' }, failedClause, { status: 'PROCESSING', leaseExpiresAt: { $lte: now } }] },
    { $set: { status: 'PROCESSING', leaseOwner: WORKER_ID, leaseToken: token, leaseExpiresAt: new Date(now.getTime() + leaseMs()), lastAttemptAt: now }, $inc: { attempts: 1 } }
  );
  return res.modifiedCount === 1 ? NotificationDelivery.findOne({ _id: id, leaseToken: token }) : null;
}

/** Deliveries whose worker died on their LAST allowed attempt can never be claimed again: close them out. */
export async function reapExhaustedLeases() {
  const res = await NotificationDelivery.updateMany(
    { status: 'PROCESSING', leaseExpiresAt: { $lte: new Date() }, attempts: { $gte: MAX_DELIVERY_ATTEMPTS } },
    { $set: { status: 'PERMANENTLY_FAILED', errorKind: 'crashed', lastError: 'Worker stopped during the final attempt; delivery state unknown', leaseOwner: '', leaseToken: '', leaseExpiresAt: null, nextRetryAt: null } }
  );
  if (res.modifiedCount) logger.warn('deliveries closed after worker crash on final attempt', { count: res.modifiedCount });
  return res.modifiedCount || 0;
}

/** Leases then sends one delivery. Returns the fresh document, or null when another worker owns it / it is not due. */
export async function attemptDelivery(delivery, { force = false } = {}) {
  const claimed = await claimDelivery(delivery._id, { force });
  if (!claimed) return null;
  if (!claimed.to) { return finish(claimed, { status: 'SKIPPED', errorKind: '', lastError: 'No recipient address' }); }
  let result;
  try {
    result = claimed.channel === 'email'
      ? await sendEmail({ to: claimed.to, subject: claimed.subject, text: claimed.body, html: renderEmail({ heading: claimed.subject, message: claimed.body, link: claimed.link }), messageId: claimed.eventKey })
      : await sendSms({ to: claimed.to, body: claimed.body, deliveryId: String(claimed._id) });
  } catch (error) { result = { sent: false, error: String(error.message || error).slice(0, 300) }; }
  const done = result.sent
    ? { status: 'ACCEPTED', lastError: '', errorKind: '', providerMessageId: result.messageId || '', acceptedAt: new Date(), nextRetryAt: null }
    : failureUpdate(claimed, result);
  const updated = await finish(claimed, done);
  metrics.inc('campus_care_delivery_attempts_total', { channel: claimed.channel, outcome: done.status.toLowerCase() });
  logger.info('delivery attempt', { deliveryId: String(claimed._id), channel: claimed.channel, attempt: claimed.attempts, status: done.status, kind: done.errorKind || undefined, worker: WORKER_ID });
  if (done.status === 'PERMANENTLY_FAILED') logger.warn('delivery permanently failed', { deliveryId: String(claimed._id), channel: claimed.channel, attempts: claimed.attempts, kind: done.errorKind });
  return updated;
}

function failureUpdate(claimed, result) {
  const lastError = String(result.error || 'Unknown error').slice(0, 300);
  if (result.permanent) return { status: 'PERMANENTLY_FAILED', errorKind: 'permanent', lastError, nextRetryAt: null };
  if (claimed.attempts >= MAX_DELIVERY_ATTEMPTS) return { status: 'PERMANENTLY_FAILED', errorKind: 'exhausted', lastError, nextRetryAt: null };
  return { status: 'FAILED', errorKind: 'transient', lastError, nextRetryAt: new Date(Date.now() + backoffMs(claimed.attempts)) };
}

// Only the holder of THIS claim's token may write the outcome (a per-claim token, not the worker id, so even two attempts inside
// one process cannot overwrite each other). If our lease expired and another worker took over, we must not overwrite its result.
async function finish(claimed, fields) {
  const res = await NotificationDelivery.updateOne(
    { _id: claimed._id, status: 'PROCESSING', leaseToken: claimed.leaseToken },
    { $set: { ...fields, leaseOwner: '', leaseToken: '', leaseExpiresAt: null } }
  );
  const fresh = await NotificationDelivery.findById(claimed._id);
  if (res.modifiedCount !== 1) { logger.warn('delivery lease lost; result discarded', { deliveryId: String(claimed._id), worker: WORKER_ID }); return fresh; }
  await syncNotificationFlags(fresh);
  return fresh;
}

// Idempotent per (event, channel): a duplicate event never produces a second message.
async function queueDelivery({ eventId, channel, to, subject, body, link = '', notificationId = null, userId = null }) {
  if (!to) return null;
  const eventKey = `${eventId}:${channel}`.slice(0, 260);
  let delivery;
  try { delivery = await NotificationDelivery.create({ eventKey, notificationId, userId, channel, to, subject, body, link }); }
  catch (error) { if (isDuplicateKey(error)) return null; throw error; }
  track(attemptDelivery(delivery).catch(error => logger.error('delivery attempt crashed', { deliveryId: String(delivery._id), message: error.message })));
  return delivery;
}

/**
 * Background sweep (safe to run on every instance at once): reaps dead leases, then claims due work one delivery at a time.
 * A permanently failing delivery is closed out by its own attempt and never blocks the others.
 */
export async function retryFailedDeliveries({ force = false, limit = 100, concurrency = 5 } = {}) {
  await reapExhaustedLeases();
  const now = new Date();
  const settle = new Date(now.getTime() - 30 * 1000); // fresh QUEUED rows belong to the request that created them
  const due = await NotificationDelivery.find({
    attempts: { $lt: MAX_DELIVERY_ATTEMPTS },
    $or: [
      { status: 'QUEUED', createdAt: { $lte: force ? now : settle } },
      force ? { status: 'FAILED' } : { status: 'FAILED', nextRetryAt: { $lte: now } },
      { status: 'PROCESSING', leaseExpiresAt: { $lte: now } }
    ]
  }).sort({ updatedAt: 1 }).limit(limit).select('_id');
  let attempted = 0; let sent = 0; let index = 0;
  const lane = async () => {
    while (index < due.length) {
      const id = due[index++]._id;
      try {
        const result = await attemptDelivery({ _id: id }, { force });
        if (result) { attempted += 1; if (['ACCEPTED', 'DELIVERED'].includes(result.status)) sent += 1; }
      } catch (error) { logger.error('delivery sweep error', { deliveryId: String(id), message: error.message }); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, due.length) }, lane));
  return { attempted, sent, failed: attempted - sent };
}

let retryTimer = null;
export function startRetryWorker(intervalMs = Number(process.env.DELIVERY_WORKER_INTERVAL_MS || 30 * 1000)) {
  if (retryTimer) return;
  const tick = () => retryFailedDeliveries().catch(error => logger.error('delivery worker sweep failed', { message: error.message }));
  tick(); // recovers anything left QUEUED / PROCESSING by a previous process straight after a restart
  retryTimer = setInterval(tick, intervalMs);
  retryTimer.unref?.();
}
export function stopRetryWorker() { clearInterval(retryTimer); retryTimer = null; }

/** Provider callback (Twilio): only ever moves a delivery forward from ACCEPTED, so late or out-of-order callbacks are harmless. */
export async function applyProviderStatus(messageId, providerStatus) {
  const status = String(providerStatus || '').toLowerCase();
  const providerFields = { providerStatus: status };
  if (status === 'delivered') return NotificationDelivery.updateOne({ providerMessageId: messageId, status: 'ACCEPTED' }, { $set: { ...providerFields, status: 'DELIVERED', deliveredAt: new Date() } });
  if (status === 'failed' || status === 'undelivered') return NotificationDelivery.updateOne({ providerMessageId: messageId, status: { $in: ['ACCEPTED', 'DELIVERED'] } }, { $set: { ...providerFields, status: 'PERMANENTLY_FAILED', errorKind: 'permanent', lastError: `Carrier reported ${status}` } });
  return NotificationDelivery.updateOne({ providerMessageId: messageId }, { $set: providerFields });
}

/* ── Notification creation ──────────────────────────────────────────── */

export async function createNotification({ userId, complaintId, type, title, message, eventId, metadata = {} }) {
  const existing = await Notification.findOne({ eventId });
  if (existing) return { notification: existing, created: false };
  try {
    const notification = await Notification.create({ userId, complaintId: complaintId || null, type, title, message, eventId, metadata });
    return { notification, created: true };
  } catch (error) {
    if (isDuplicateKey(error)) return { notification: await Notification.findOne({ eventId }), created: false };
    throw error;
  }
}

const smsText = message => `Campus Care: ${message}`.slice(0, 300);

/** In-app + email + SMS notification for one user. `suffix` distinguishes repeat events (e.g. a history id). */
export async function notifyUser(userOrId, { complaint = null, type, title, message, suffix = '', metadata = {} }) {
  const user = userOrId?.email !== undefined && userOrId?.isActive !== undefined ? userOrId : await User.findById(userOrId).select('email mobile isActive');
  if (!user || user.isActive === false) return null;
  const eventId = [complaint?._id || 'system', type, user._id, suffix].filter(Boolean).join(':').slice(0, 230);
  const { notification, created } = await createNotification({ userId: user._id, complaintId: complaint?._id, type, title, message, eventId, metadata: { ...metadata, complaintCode: complaint?.complaintId } });
  if (!created) return notification;
  const link = complaint ? complaintLink(complaint) : clientBase();
  const base = { eventId, notificationId: notification._id, userId: user._id, link };
  await queueDelivery({ ...base, channel: 'email', to: user.email, subject: title, body: `${message}${complaint ? `\n\nOpen: ${link}` : ''}` });
  await queueDelivery({ ...base, channel: 'sms', to: user.mobile, subject: '', body: smsText(message) });
  return notification;
}

export async function notifyAdmins(complaint, { type = 'admin', title, message, suffix = '', metadata = {} }) {
  const admins = await User.find({ role: 'admin', isActive: true }).select('email mobile isActive');
  return Promise.all(admins.map(admin => notifyUser(admin, { complaint, type, title, message, suffix, metadata })));
}

/** Email only, for people who have no account yet (registration lifecycle). Their mobile number is never verified, so it is never texted. */
export async function notifyApplicant(request, { type, title, message, suffix = '' }) {
  const eventId = `registration:${request._id}:${type}:${suffix}`.slice(0, 230);
  const base = { eventId, link: clientBase() };
  await queueDelivery({ ...base, channel: 'email', to: request.email, subject: title, body: message });
}

/** Never let a notification problem break the business operation. */
export async function safeNotify(fn, ...args) {
  try { return await fn(...args); } catch (error) { logger.error('notification failed', { message: error.message }); return null; }
}
