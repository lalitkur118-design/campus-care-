import User from '../models/User.js';
import Staff from '../models/Staff.js';
import Complaint from '../models/Complaint.js';
import Feedback from '../models/Feedback.js';
import RegistrationRequest from '../models/RegistrationRequest.js';
import ComplaintHistory from '../models/ComplaintHistory.js';
import { FINISHED_STATUSES } from '../lib/constants.js';
import { escapeRegex } from '../lib/validators.js';

export const PENDING = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'REOPENED'];
export const IN_PROGRESS = ['ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'];
export const RESOLVED = ['RESOLVED', 'CLOSED'];

async function resolutionHours(match) {
  const rows = await Complaint.find({ ...match, resolvedAt: { $ne: null } }).sort({ resolvedAt: -1 }).limit(20000).select('createdAt resolvedAt').lean();
  if (!rows.length) return null;
  return Number((rows.reduce((t, r) => t + (r.resolvedAt - r.createdAt), 0) / rows.length / 3600000).toFixed(1));
}
const mean = (sum, n, digits) => Number((sum / n).toFixed(digits));

async function counts(match) {
  const rows = await Complaint.aggregate([{ $match: match }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const byStatus = Object.fromEntries(rows.map(r => [r._id, r.n]));
  const sum = list => list.reduce((t, s) => t + (byStatus[s] || 0), 0);
  return { total: rows.reduce((t, r) => t + r.n, 0), pending: sum(PENDING), inProgress: sum(IN_PROGRESS), resolved: sum(RESOLVED), rejected: byStatus.REJECTED || 0, byStatus };
}

export async function adminStats(req, res) {
  const alive = { isActive: true, deletedAt: null };
  const monthAgo = new Date(Date.now() - 30 * 86400000);
  const [students, faculty, staff, base, overdue, registeredLast30Days, recent] = await Promise.all([
    User.countDocuments({ ...alive, role: 'student' }), User.countDocuments({ ...alive, role: 'faculty' }), Staff.countDocuments({ isActive: true, removedAt: null }),
    counts({}), Complaint.countDocuments({ dueAt: { $lt: new Date() }, status: { $nin: FINISHED_STATUSES } }),
    RegistrationRequest.countDocuments({ status: 'ACTIVATED', activatedAt: { $gte: monthAgo } }),
    ComplaintHistory.find().sort({ createdAt: -1 }).limit(8).populate('complaintId', 'complaintId title').lean()
  ]);
  res.json({ students, faculty, staff, complaints: { ...base, overdue }, registeredLast30Days, recentActivity: recent.map(h => ({ id: h._id, action: h.action, toStatus: h.toStatus, by: h.performedByName, role: h.performedByRole, at: h.createdAt, complaintId: h.complaintId?._id, code: h.complaintId?.complaintId, title: h.complaintId?.title })) });
}

export async function myStats(req, res) { res.json(await counts({ userId: req.user._id })); }

export async function staffStats(req, res) {
  const staff = await Staff.findOne({ userId: req.user._id });
  if (!staff) return res.json({ total: 0, pending: 0, inProgress: 0, resolved: 0, pendingAssignments: 0, accepted: 0, averageRating: null, averageResolutionHours: null });
  const match = { assignedTo: staff._id };
  const [base, pendingAssignments, accepted, rating, resolveTime] = await Promise.all([
    counts(match), Complaint.countDocuments({ ...match, 'assignment.status': 'PENDING' }), Complaint.countDocuments({ ...match, status: 'ACCEPTED' }),
    Feedback.aggregate([{ $match: { staffId: staff._id } }, { $group: { _id: null, sum: { $sum: '$rating' }, n: { $sum: 1 } } }]),
    resolutionHours(match)
  ]);
  res.json({ ...base, pendingAssignments, accepted, averageRating: rating[0] ? mean(rating[0].sum, rating[0].n, 2) : null, averageResolutionHours: resolveTime });
}

function dailyCounts(rows) {
  const counts = new Map();
  for (const r of rows) { const day = r.createdAt.toISOString().slice(0, 10); counts.set(day, (counts.get(day) || 0) + 1); }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count }));
}

export async function analytics(req, res) {
  const since = new Date(Date.now() - 30 * 86400000);
  const group = field => Complaint.aggregate([{ $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $sort: { n: -1 } }]);
  const [byStatus, byCategory, byPriority, byDepartment, daily, resolveTime, rating, perStaff] = await Promise.all([
    group('status'), group('category'), group('priority'), group('department'),
    Complaint.find({ createdAt: { $gte: since } }).select('createdAt').lean(),
    resolutionHours({}),
    Feedback.aggregate([{ $group: { _id: null, sum: { $sum: '$rating' }, n: { $sum: 1 } } }]),
    Complaint.aggregate([{ $match: { assignedTo: { $ne: null } } }, { $group: { _id: { staff: '$assignedTo', status: '$status' }, n: { $sum: 1 } } }])
  ]);
  const tally = new Map();
  for (const row of perStaff) { const key = String(row._id.staff); const t = tally.get(key) || { staffId: row._id.staff, assigned: 0, resolved: 0 }; t.assigned += row.n; if (RESOLVED.includes(row._id.status)) t.resolved += row.n; tally.set(key, t); }
  const topStaff = [...tally.values()].sort((a, b) => b.assigned - a.assigned).slice(0, 20);
  const staffDocs = await Staff.find({ _id: { $in: topStaff.map(p => p.staffId) } }).select('name department');
  const names = new Map(staffDocs.map(s => [String(s._id), s]));
  const shape = rows => rows.map(r => ({ label: r._id || 'Unspecified', count: r.n }));
  res.json({
    byStatus: shape(byStatus), byCategory: shape(byCategory), byPriority: shape(byPriority), byDepartment: shape(byDepartment),
    dailyLast30Days: dailyCounts(daily),
    averageResolutionHours: resolveTime,
    averageRating: rating[0] ? mean(rating[0].sum, rating[0].n, 2) : null, ratingCount: rating[0]?.n || 0,
    staffPerformance: topStaff.map(p => ({ staffId: p.staffId, name: names.get(String(p.staffId))?.name || 'Unknown', department: names.get(String(p.staffId))?.department || '', assigned: p.assigned, resolved: p.resolved }))
  });
}

const csvCell = value => {
  let s = value instanceof Date ? value.toISOString() : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
};

export async function exportComplaints(req, res) {
  const filter = {};
  if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status;
  if (typeof req.query.category === 'string' && req.query.category) filter.category = req.query.category;
  const range = {};
  if (typeof req.query.from === 'string' && !Number.isNaN(Date.parse(req.query.from))) range.$gte = new Date(req.query.from);
  if (typeof req.query.to === 'string' && !Number.isNaN(Date.parse(req.query.to))) range.$lte = new Date(`${req.query.to}T23:59:59.999Z`);
  if (Object.keys(range).length) filter.createdAt = range;
  const complaints = await Complaint.find(filter).sort({ createdAt: -1 }).limit(10000).populate('userId', 'name rollNumber collegeId').lean();
  const head = ['Complaint ID', 'Title', 'Category', 'Department', 'Location', 'Priority', 'Status', 'Submitted By', 'Roll no./ID', 'Assigned To', 'Created', 'Due', 'Resolved'];
  const rows = complaints.map(c => [c.complaintId, c.title, c.category, c.department, c.location, c.priority, c.status, c.userId?.name, c.userId?.rollNumber || c.userId?.collegeId, c.assignedStaffName, c.createdAt, c.dueAt, c.resolvedAt]);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="complaints-${new Date().toISOString().slice(0, 10)}.csv"` });
  res.send([head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n'));
}

export { escapeRegex };
