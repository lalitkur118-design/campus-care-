import Notification from '../models/Notification.js';
import NotificationDelivery from '../models/NotificationDelivery.js';
import { cleanupRegistrations } from './registrationService.js';
import { cleanupOrphanUploads } from './uploadCleanup.js';
import { logger } from '../lib/logger.js';

const DAY = 86400000;
let timer = null;

/**
 * Retention policy (all configurable):
 *  - Unverified registration attempts are deleted after 24 hours.
 *  - READ notifications and ACCEPTED/DELIVERED delivery records older than NOTIFICATION_RETENTION_DAYS (default 180) are deleted.
 *    Unread notifications and failed deliveries are never removed. Set the variable to 0 to keep everything.
 *  - Stored images that no complaint references and that are older than UPLOAD_ORPHAN_GRACE_HOURS (default 24) are deleted.
 */
export async function runMaintenance(now = Date.now()) {
  const report = { registrations: 0, notifications: 0, deliveries: 0, orphanUploads: 0 };
  report.registrations = await cleanupRegistrations(now);
  const days = Number(process.env.NOTIFICATION_RETENTION_DAYS ?? 180);
  if (days > 0) {
    const cutoff = new Date(now - days * DAY);
    report.notifications = (await Notification.deleteMany({ isRead: true, createdAt: { $lt: cutoff } })).deletedCount || 0;
    report.deliveries = (await NotificationDelivery.deleteMany({ status: { $in: ['ACCEPTED', 'DELIVERED', 'SKIPPED'] }, createdAt: { $lt: cutoff } })).deletedCount || 0;
  }
  report.orphanUploads = await cleanupOrphanUploads().catch(error => { logger.error('orphan upload cleanup failed', { message: error.message }); return 0; });
  return report;
}

export function startMaintenance(intervalMs = 60 * 60 * 1000) {
  if (timer) return;
  timer = setInterval(() => runMaintenance().catch(error => logger.error('maintenance failed', { message: error.message })), intervalMs);
  timer.unref?.();
}
export function stopMaintenance() { clearInterval(timer); timer = null; }
