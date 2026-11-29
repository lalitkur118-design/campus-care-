import { clearAccountThrottle } from '../lib/loginThrottle.js';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import User from '../models/User.js';
import Staff from '../models/Staff.js';
import Complaint from '../models/Complaint.js';
import { escapeRegex, isValidRollNumber, normalizeMobile, passwordProblem } from '../lib/validators.js';
import { pageParams, pageMeta } from '../lib/http.js';
import { ACTIVE_WORK_STATUSES } from '../lib/constants.js';
import { audit } from '../lib/audit.js';
import { isDuplicateKey } from '../lib/duplicate.js';

export function publicUser(user) {
  const o = user.toObject ? user.toObject() : { ...user };
  delete o.password; delete o.passwordReset; delete o.__v;
  return o;
}
export const tempPassword = () => `Cc${crypto.randomBytes(6).toString('base64url')}9`;

export async function createUser(req, res) {
  const { name, collegeId, department, year, hostel, email, username, role = 'student' } = req.body;
  const mobile = req.body.mobile ? normalizeMobile(req.body.mobile) : undefined;
  if (req.body.mobile && !mobile) return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' });
  const password = req.body.temporaryPassword;
  const problem = passwordProblem(password); if (problem) return res.status(400).json({ message: problem });
  try {
    const user = await User.create({ name, collegeId, rollNumber: isValidRollNumber(collegeId) ? collegeId : undefined, department, year, hostel, email, mobile, username, role, password: await bcrypt.hash(password, 12), isFirstLogin: true });
    if (role === 'staff') await Staff.create({ userId: user._id, name, email, phone: mobile, department });
    await audit(req, 'user_created', 'User', user._id, { role });
    res.status(201).json({ message: 'User created successfully', user: publicUser(user), credentials: { username: user.username, temporaryPassword: password } });
  } catch (error) {
    if (isDuplicateKey(error)) return res.status(409).json({ message: 'Username, email, mobile or college ID already exists' });
    throw error;
  }
}

export async function listUsers(req, res) {
  const filter = { deletedAt: null };
  if (req.query.includeRemoved === 'true') delete filter.deletedAt;
  if (['student', 'faculty', 'staff', 'admin'].includes(req.query.role)) filter.role = req.query.role;
  if (req.query.active === 'true' || req.query.active === 'false') filter.isActive = req.query.active === 'true';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search) { const rx = new RegExp(escapeRegex(search), 'i'); filter.$or = [{ name: rx }, { username: rx }, { email: rx }, { collegeId: rx }]; }
  const paging = pageParams(req, 20);
  const [users, total] = await Promise.all([User.find(filter).select('-password').sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit), User.countDocuments(filter)]);
  res.json({ users, pagination: pageMeta(total, paging) });
}

export async function getUser(req, res) { const user = await User.findById(req.params.id).select('-password'); if (!user) return res.status(404).json({ message: 'User not found' }); res.json({ user }); }

export async function updateUser(req, res) {
  const allowed = ['name', 'collegeId', 'department', 'year', 'hostel', 'email', 'mobile', 'role'];
  const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
  if (update.role === 'admin') return res.status(403).json({ message: 'You are not authorized to assign admin role' });
  if (update.mobile) { update.mobile = normalizeMobile(update.mobile); if (!update.mobile) return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' }); }
  const existing = await User.findById(req.params.id);
  if (!existing) return res.status(404).json({ message: 'User not found' });
  if (existing.role === 'admin') return res.status(403).json({ message: 'Admin accounts cannot be modified here' });
  if (update.mobile && update.mobile !== existing.mobile) update.mobileVerified = false;
  if (update.collegeId && isValidRollNumber(update.collegeId) && !existing.rollNumber) update.rollNumber = update.collegeId;
  try {
    await User.updateOne({ _id: req.params.id }, update, { runValidators: true });
    const user = await User.findById(req.params.id).select('-password');
    if (update.role === 'staff' && !(await Staff.exists({ userId: user._id }))) await Staff.create({ userId: user._id, name: user.name, email: user.email, phone: user.mobile, department: user.department });
    await audit(req, 'user_updated', 'User', user._id, { fields: Object.keys(update) });
    res.json({ user });
  } catch (error) { if (isDuplicateKey(error)) return res.status(409).json({ message: 'Email, mobile or college ID already exists' }); throw error; }
}

export async function updateStatus(req, res) {
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ message: 'User not found' });
  if (target.role === 'admin' || target._id.equals(req.user._id)) return res.status(400).json({ message: 'This account cannot be deactivated' });
  const isActive = Boolean(req.body.isActive);
  target.isActive = isActive; await target.save();
  await Staff.updateOne({ userId: target._id }, { isActive });
  await audit(req, isActive ? 'user_activated' : 'user_deactivated', 'User', target._id);
  res.json({ user: publicUser(target) });
}

export async function resetPassword(req, res) {
  const password = req.body.temporaryPassword;
  const problem = passwordProblem(password); if (problem) return res.status(400).json({ message: problem });
  const user = await User.findById(req.params.id);
  if (!user || user.role === 'admin') return res.status(404).json({ message: 'User not found' });
  user.password = await bcrypt.hash(password, 12); user.isFirstLogin = true; user.passwordChangedAt = new Date(); user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  await clearAccountThrottle([user.email, user.username, user.rollNumber]);
  await audit(req, 'user_password_reset', 'User', user._id);
  res.json({ message: 'Password reset', credentials: { username: user.username, temporaryPassword: password } });
}

// "Delete" is a soft removal: the account is deactivated and hidden, all history is preserved.
export async function deleteUser(req, res) {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (user.role === 'admin' || user._id.equals(req.user._id)) return res.status(400).json({ message: 'This account cannot be removed' });
  const staff = await Staff.findOne({ userId: user._id });
  if (staff && await Complaint.exists({ assignedTo: staff._id, status: { $in: ACTIVE_WORK_STATUSES } })) return res.status(400).json({ message: 'Reassign this staff member\'s active complaints first' });
  user.isActive = false; user.deletedAt = new Date(); await user.save();
  if (staff) { staff.isActive = false; staff.removedAt = new Date(); await staff.save(); }
  await audit(req, 'user_removed', 'User', user._id);
  res.json({ message: 'User removed' });
}
