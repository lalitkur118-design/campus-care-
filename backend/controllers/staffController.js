import bcrypt from 'bcryptjs';
import Staff from '../models/Staff.js';
import User from '../models/User.js';
import Complaint from '../models/Complaint.js';
import Feedback from '../models/Feedback.js';
import { normalizeMobile } from '../lib/validators.js';
import { ACTIVE_WORK_STATUSES } from '../lib/constants.js';
import { pageParams, pageMeta, escapeRegex } from '../lib/http.js';
import { tempPassword } from './userController.js';
import { audit } from '../lib/audit.js';
import { isDuplicateKey } from '../lib/duplicate.js';

export function publicStaff(staff) {
  return { id: staff._id, userId: staff.userId, name: staff.name, email: staff.email, phone: staff.phone, department: staff.department, designation: staff.designation, specialization: staff.specialization, isActive: staff.isActive, createdAt: staff.createdAt };
}

export async function createStaff(req, res) {
  const { name, email, department, designation, specialization } = req.body;
  const phone = req.body.phone ? normalizeMobile(req.body.phone) : undefined;
  if (req.body.phone && !phone) return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' });
  const emailLower = email.trim().toLowerCase();
  const username = (req.body.username || emailLower.split('@')[0]).toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  const password = req.body.temporaryPassword || tempPassword();
  try {
    let user = await User.findOne({ email: emailLower });
    if (user && user.role !== 'staff') return res.status(409).json({ message: 'A non-staff account already uses this email' });
    let issued = false;
    if (!user) {
      user = await User.create({ name, collegeId: `STAFF-${Date.now().toString(36).toUpperCase()}`, department, email: emailLower, mobile: phone, username, role: 'staff', password: await bcrypt.hash(password, 12), isFirstLogin: true });
      issued = true;
    }
    const staff = await Staff.create({ userId: user._id, name, email: emailLower, phone, department, designation, specialization });
    await audit(req, 'staff_created', 'Staff', staff._id, { department });
    res.status(201).json({ staff: publicStaff(staff), credentials: issued ? { username: user.username, temporaryPassword: password } : null });
  } catch (error) {
    if (isDuplicateKey(error)) return res.status(409).json({ message: 'A staff member or user with this email or username already exists' });
    throw error;
  }
}

export async function listStaff(req, res) {
  const filter = { removedAt: null };
  if (typeof req.query.department === 'string' && req.query.department) filter.department = req.query.department;
  if (req.query.active === 'true' || req.query.active === 'false') filter.isActive = req.query.active === 'true';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search) { const rx = new RegExp(escapeRegex(search), 'i'); filter.$or = [{ name: rx }, { email: rx }, { department: rx }]; }
  const paging = pageParams(req, 50);
  const [staff, total] = await Promise.all([Staff.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit), Staff.countDocuments(filter)]);
  const ids = staff.map(s => s._id);
  const [workload, ratings] = await Promise.all([
    Complaint.aggregate([{ $match: { assignedTo: { $in: ids }, status: { $in: ACTIVE_WORK_STATUSES } } }, { $group: { _id: '$assignedTo', n: { $sum: 1 } } }]),
    Feedback.aggregate([{ $match: { staffId: { $in: ids } } }, { $group: { _id: '$staffId', sum: { $sum: '$rating' }, n: { $sum: 1 } } }])
  ]);
  const load = new Map(workload.map(w => [String(w._id), w.n])); const rate = new Map(ratings.map(r => [String(r._id), r]));
  res.json({ staff: staff.map(s => ({ ...publicStaff(s), assignedComplaints: load.get(String(s._id)) || 0, averageRating: rate.get(String(s._id)) ? Number((rate.get(String(s._id)).sum / rate.get(String(s._id)).n).toFixed(2)) : null })), pagination: pageMeta(total, paging) });
}

export async function getStaff(req, res) {
  const staff = await Staff.findById(req.params.id);
  if (!staff) return res.status(404).json({ message: 'Staff not found' });
  res.json({ staff: publicStaff(staff) });
}

export async function updateStaff(req, res) {
  const allowed = ['name', 'email', 'phone', 'department', 'designation', 'specialization'];
  const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
  if (update.phone) { update.phone = normalizeMobile(update.phone); if (!update.phone) return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' }); }
  try {
    const staff = await Staff.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!staff) return res.status(404).json({ message: 'Staff not found' });
    if (staff.userId) await User.updateOne({ _id: staff.userId }, { name: staff.name, email: staff.email, mobile: staff.phone, department: staff.department });
    await audit(req, 'staff_updated', 'Staff', staff._id, { fields: Object.keys(update) });
    res.json({ staff: publicStaff(staff) });
  } catch (error) {
    if (isDuplicateKey(error)) return res.status(409).json({ message: 'Email already exists' });
    throw error;
  }
}

async function guardActiveWork(staffId) { return Complaint.countDocuments({ assignedTo: staffId, status: { $in: ACTIVE_WORK_STATUSES } }); }

export async function toggleStaffStatus(req, res) {
  const isActive = Boolean(req.body.isActive);
  if (!isActive) { const n = await guardActiveWork(req.params.id); if (n) return res.status(400).json({ message: `Reassign ${n} active complaint(s) before deactivating this staff member` }); }
  const staff = await Staff.findByIdAndUpdate(req.params.id, { isActive }, { new: true });
  if (!staff) return res.status(404).json({ message: 'Staff not found' });
  if (staff.userId) await User.updateOne({ _id: staff.userId }, { isActive });
  await audit(req, isActive ? 'staff_activated' : 'staff_deactivated', 'Staff', staff._id);
  res.json({ staff: publicStaff(staff) });
}

// Removal is soft: history, ratings and assignments stay intact.
export async function deleteStaff(req, res) {
  const n = await guardActiveWork(req.params.id);
  if (n > 0) return res.status(400).json({ message: `Cannot remove staff with ${n} active complaint(s). Reassign them first.` });
  const staff = await Staff.findByIdAndUpdate(req.params.id, { isActive: false, removedAt: new Date() }, { new: true });
  if (!staff) return res.status(404).json({ message: 'Staff not found' });
  if (staff.userId) await User.updateOne({ _id: staff.userId }, { isActive: false, deletedAt: new Date() });
  await audit(req, 'staff_removed', 'Staff', staff._id);
  res.json({ message: 'Staff removed' });
}
