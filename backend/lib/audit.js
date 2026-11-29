import AuditLog from '../models/AuditLog.js';
import { logger } from './logger.js';

export async function audit(req, action, entityType, entityId, meta = {}, actorOverride) {
  try {
    const actor = actorOverride || req?.user;
    await AuditLog.create({
      actorId: actor?._id || null, actorName: actor?.name || '', actorRole: actor?.role || '',
      action, entityType, entityId: entityId ? String(entityId) : '', meta, ip: req?.ip || ''
    });
    // The same event goes to the structured log (ids only, no personal content), so authentication and complaint activity can be monitored.
    logger.info('audit', { action, entityType, entityId: entityId ? String(entityId) : '', actorId: actor?._id ? String(actor._id) : '', role: actor?.role || '', ip: req?.ip || '' });
  } catch (error) { logger.error('audit write failed', { action, message: error.message }); }
}
