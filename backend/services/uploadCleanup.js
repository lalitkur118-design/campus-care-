import Complaint from '../models/Complaint.js';
import { listStored, removeAll, driverName } from '../lib/storage.js';
import { logger } from '../lib/logger.js';
import { metrics } from '../lib/metrics.js';

/**
 * Removes stored images that no complaint references (an upload whose complaint was never created, or a crash between the two steps).
 * Only objects older than UPLOAD_ORPHAN_GRACE_HOURS (default 24) are considered, so uploads that are still being attached are never touched.
 * Works through at most `limit` objects per run; the next run continues where this one stopped being needed.
 */
export async function cleanupOrphanUploads({ graceMs = Number(process.env.UPLOAD_ORPHAN_GRACE_HOURS || 24) * 3600000, limit = 500 } = {}) {
  if (graceMs <= 0) return 0;
  const which = driverName();
  const candidates = await listStored(which, { olderThanMs: graceMs, limit });
  const orphans = [];
  for (const filename of candidates) {
    const used = await Complaint.exists({ $or: [{ 'attachments.filename': filename }, { 'resolutionEvidence.filename': filename }] });
    if (!used) orphans.push({ filename, storage: which });
  }
  if (orphans.length) { await removeAll(orphans); metrics.inc('campus_care_orphan_uploads_deleted_total', {}, orphans.length); logger.info('orphan uploads removed', { count: orphans.length, driver: which }); }
  return orphans.length;
}
