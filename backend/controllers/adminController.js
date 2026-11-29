import Department from '../models/Department.js';
import AuditLog from '../models/AuditLog.js';
import NotificationDelivery from '../models/NotificationDelivery.js';
import { pageParams, pageMeta, escapeRegex } from '../lib/http.js';
import { DELIVERY_STATUSES } from '../models/NotificationDelivery.js';
import { retryFailedDeliveries } from '../services/notificationService.js';
import { audit } from '../lib/audit.js';
import { isDuplicateKey } from '../lib/duplicate.js';

export async function listDepartments(req, res) {
  const filter = req.user.role === 'admin' && req.query.all === 'true' ? {} : { isActive: true };
  res.json({ departments: await Department.find(filter).sort({ name: 1 }) });
}

export async function createDepartment(req, res) {
  try {
    const department = await Department.create({ name: req.body.name, description: req.body.description });
    await audit(req, 'department_created', 'Department', department._id, { name: department.name });
    res.status(201).json({ department });
  } catch (error) { if (isDuplicateKey(error)) return res.status(409).json({ message: 'Department already exists' }); throw error; }
}

export async function updateDepartment(req, res) {
  const update = {};
  for (const key of ['name', 'description']) if (req.body[key] !== undefined) update[key] = req.body[key];
  if (req.body.isActive !== undefined) update.isActive = Boolean(req.body.isActive);
  try {
    const department = await Department.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!department) return res.status(404).json({ message: 'Department not found' });
    await audit(req, 'department_updated', 'Department', department._id, update);
    res.json({ department });
  } catch (error) { if (isDuplicateKey(error)) return res.status(409).json({ message: 'Department already exists' }); throw error; }
}

export async function listAuditLogs(req, res) {
  const filter = {};
  if (typeof req.query.action === 'string' && req.query.action) filter.action = req.query.action;
  if (typeof req.query.q === 'string' && req.query.q.trim()) { const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i'); filter.$or = [{ actorName: rx }, { action: rx }, { entityId: rx }]; }
  const paging = pageParams(req, 30);
  const [logs, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit), AuditLog.countDocuments(filter)]);
  res.json({ logs, pagination: pageMeta(total, paging) });
}

export async function listDeliveries(req, res) {
  const filter = {};
  if (DELIVERY_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (['email', 'sms'].includes(req.query.channel)) filter.channel = req.query.channel;
  const paging = pageParams(req, 30);
  const [deliveries, total, failed] = await Promise.all([
    NotificationDelivery.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).select('-body'),
    NotificationDelivery.countDocuments(filter), NotificationDelivery.countDocuments({ status: { $in: ['FAILED', 'PERMANENTLY_FAILED'] } })
  ]);
  res.json({ deliveries, failed, pagination: pageMeta(total, paging) });
}

export async function retryDeliveries(req, res) {
  const result = await retryFailedDeliveries({ force: true });
  await audit(req, 'deliveries_retried', 'NotificationDelivery', '', result);
  res.json(result);
}
