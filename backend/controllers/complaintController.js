import Complaint from '../models/Complaint.js';
import User from '../models/User.js';
import Staff from '../models/Staff.js';
import Feedback from '../models/Feedback.js';
import ComplaintHistory from '../models/ComplaintHistory.js';
import { nextSequence } from '../models/Counter.js';
import { notifyUser, notifyAdmins, safeNotify } from '../services/notificationService.js';
import { pipeline } from 'node:stream/promises';
import { saveImages } from '../lib/upload.js';
import { readStored, signedDownloadUrl, removeAll } from '../lib/storage.js';
import { pageParams, pageMeta, escapeRegex } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { ADMIN_TRANSITIONS, STAFF_TRANSITIONS, SLA_DAYS, REOPEN_WINDOW_DAYS, FINISHED_STATUSES, STATUSES, CATEGORIES } from '../lib/constants.js';
import { isDuplicateKey } from '../lib/duplicate.js';

const POPULATE_USER = 'name username collegeId rollNumber email';
const label = status => status.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());

async function newComplaintId() {
  const year = new Date().getFullYear();
  return `CC-${year}-${String(await nextSequence(`complaint-${year}`)).padStart(6, '0')}`;
}

async function recordHistory(complaint, action, data, user) {
  return ComplaintHistory.create({
    complaintId: complaint._id, action,
    fromStatus: data.fromStatus || null, toStatus: data.toStatus || null,
    fromAssignedTo: data.fromAssignedTo || null, toAssignedTo: data.toAssignedTo || null,
    remarks: data.remarks || '', performedBy: user._id, performedByName: user.name, performedByRole: user.role
  });
}

const staffProfileFor = user => Staff.findOne({ userId: user._id });

async function accessFor(user, complaint) {
  const isAdmin = user.role === 'admin';
  const isOwner = String(complaint.userId?._id || complaint.userId) === String(user._id);
  let staff = null; let isAssignedStaff = false;
  if (user.role === 'staff') { staff = await staffProfileFor(user); isAssignedStaff = Boolean(staff && complaint.assignedTo && String(complaint.assignedTo._id || complaint.assignedTo) === String(staff._id)); }
  return { isAdmin, isOwner, isAssignedStaff, staff };
}

function loadFull(id) {
  return Complaint.findById(id).populate('userId', POPULATE_USER).populate('assignedTo', 'name email phone department designation');
}

/* ── Listing ─────────────────────────────────────────────────────────── */

function listFilter(req, base = {}) {
  const f = { ...base };
  const q = req.query;
  if (typeof q.status === 'string' && STATUSES.includes(q.status)) f.status = q.status;
  if (typeof q.category === 'string' && CATEGORIES.includes(q.category)) f.category = q.category;
  if (typeof q.priority === 'string' && ['low', 'medium', 'high'].includes(q.priority)) f.priority = q.priority;
  if (typeof q.department === 'string' && q.department) f.department = q.department;
  if (typeof q.assignedTo === 'string' && /^[a-f\d]{24}$/i.test(q.assignedTo)) f.assignedTo = q.assignedTo;
  if (q.overdue === 'true') { f.dueAt = { $lt: new Date() }; f.status = { $nin: FINISHED_STATUSES }; }
  if (typeof q.q === 'string' && q.q.trim()) { const rx = new RegExp(escapeRegex(q.q.trim().slice(0, 80)), 'i'); f.$or = [{ title: rx }, { complaintId: rx }, { description: rx }, { location: rx }]; }
  return f;
}

async function paged(req, res, filter, populate) {
  const paging = pageParams(req);
  let query = Complaint.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit);
  for (const [path, select] of populate) query = query.populate(path, select);
  const [complaints, total] = await Promise.all([query, Complaint.countDocuments(filter)]);
  res.json({ complaints, pagination: pageMeta(total, paging) });
}

export const myComplaints = (req, res) => paged(req, res, listFilter(req, { userId: req.user._id }), [['assignedTo', 'name department']]);
export const allComplaints = (req, res) => paged(req, res, listFilter(req), [['userId', POPULATE_USER], ['assignedTo', 'name email department']]);

export async function assignedComplaints(req, res) {
  const staff = await staffProfileFor(req.user);
  if (!staff) return res.json({ complaints: [], pagination: pageMeta(0, pageParams(req)) });
  return paged(req, res, listFilter(req, { assignedTo: staff._id }), [['userId', 'name username collegeId'], ['assignedTo', 'name department']]);
}

/* ── Create ──────────────────────────────────────────────────────────── */

export async function createComplaint(req, res) {
  const { category, title, description, location = '', department = '', priority = 'medium' } = req.body;
  const attachments = await saveImages(req.files);
  let complaint;
  for (let attempt = 0; !complaint; attempt += 1) {
    try {
      complaint = await Complaint.create({ complaintId: await newComplaintId(), userId: req.user._id, category, title, description, location, department, priority, attachments, dueAt: new Date(Date.now() + SLA_DAYS[priority] * 86400000) });
    } catch (error) {
      if (!isDuplicateKey(error) || attempt >= 8) { await removeAll(attachments); throw error; } // never leave uploaded files behind a complaint that was not created
    } // ID collision: draw the next number
  }
  await recordHistory(complaint, 'created', { toStatus: 'SUBMITTED', remarks: 'Complaint submitted' }, req.user);
  await safeNotify(notifyUser, req.user, { complaint, type: 'submitted', title: `Complaint ${complaint.complaintId} submitted`, message: `We received your complaint "${complaint.title}". You will be notified as it progresses.` });
  await safeNotify(notifyAdmins, complaint, { type: 'admin', title: 'New complaint to review', message: `${complaint.complaintId} "${complaint.title}" was submitted by ${req.user.name} and needs assignment.`, suffix: 'new' });
  res.status(201).json({ complaint: await loadFull(complaint._id) });
}

/* ── Read ────────────────────────────────────────────────────────────── */

export async function getComplaint(req, res) {
  const complaint = await loadFull(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  const access = await accessFor(req.user, complaint);
  if (!access.isAdmin && !access.isOwner && !access.isAssignedStaff) return res.status(403).json({ message: 'You do not have access to this complaint' });
  const [history, feedback] = await Promise.all([
    ComplaintHistory.find({ complaintId: complaint._id }).sort({ createdAt: 1 }).populate('performedBy', 'name role'),
    Feedback.findOne({ complaintId: complaint._id })
  ]);
  res.json({ complaint, history, feedback, permissions: { canManage: access.isAdmin, canRespond: access.isAssignedStaff && complaint.assignment?.status === 'PENDING', canWork: access.isAssignedStaff && complaint.assignment?.status === 'ACCEPTED', canReopen: access.isOwner && canReopen(complaint), canGiveFeedback: access.isOwner && ['RESOLVED', 'CLOSED'].includes(complaint.status) && !feedback } });
}

export async function getComplaintHistory(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  const access = await accessFor(req.user, complaint);
  if (!access.isAdmin && !access.isOwner && !access.isAssignedStaff) return res.status(403).json({ message: 'Access denied' });
  res.json({ history: await ComplaintHistory.find({ complaintId: complaint._id }).sort({ createdAt: 1 }).populate('performedBy', 'name role') });
}

/** Authorisation for a file: only the complaint's owner, its assigned staff, or an admin; the file must belong to that complaint. */
async function authorizedFile(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) { res.status(404).json({ message: 'Complaint not found' }); return null; }
  const access = await accessFor(req.user, complaint);
  if (!access.isAdmin && !access.isOwner && !access.isAssignedStaff) { res.status(403).json({ message: 'Access denied' }); return null; }
  const file = [...complaint.attachments, ...complaint.resolutionEvidence].find(f => f.filename === req.params.filename);
  if (!file) { res.status(404).json({ message: 'File not found' }); return null; }
  return file;
}

export async function downloadFile(req, res) {
  const file = await authorizedFile(req, res); if (!file) return;
  const stored = await readStored(file);
  if (!stored) return res.status(404).json({ message: 'File not found' });
  res.set({ 'Content-Type': file.mimeType, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=300' });
  try { await pipeline(stored.stream, res); } catch (error) { if (!res.headersSent) throw error; res.destroy(); }
}

/** Short-lived signed URL (S3 driver) for a file the caller is allowed to see; `url: null` means "use the download endpoint". */
export async function fileUrl(req, res) {
  const file = await authorizedFile(req, res); if (!file) return;
  const signed = await signedDownloadUrl(file);
  res.set('Cache-Control', 'no-store');
  res.json(signed ? { url: signed.url, expiresInSeconds: signed.expiresInSeconds } : { url: null });
}

/* ── Admin: manual assignment ────────────────────────────────────────── */

export async function assignComplaint(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  if (['RESOLVED', 'CLOSED', 'REJECTED'].includes(complaint.status)) return res.status(409).json({ message: `A ${label(complaint.status).toLowerCase()} complaint cannot be assigned` });
  const staff = await Staff.findById(req.body.staffId);
  if (!staff || !staff.isActive || staff.removedAt) return res.status(400).json({ message: 'Choose an active staff member' });
  const staffUser = staff.userId && await User.findById(staff.userId).select('email mobile isActive name');
  if (!staffUser || !staffUser.isActive) return res.status(400).json({ message: 'This staff member has no active login account' });
  if (complaint.assignedTo && String(complaint.assignedTo) === String(staff._id) && complaint.assignment?.status === 'PENDING') return res.status(409).json({ message: 'Already assigned to this staff member and awaiting their response' });

  const previous = complaint.assignedTo ? await Staff.findById(complaint.assignedTo) : null;
  const fromStatus = complaint.status;
  Object.assign(complaint, { assignedTo: staff._id, assignedStaffName: staff.name, status: 'ASSIGNED', department: complaint.department || staff.department || '' });
  complaint.assignment = { status: 'PENDING', assignedBy: req.user._id, assignedAt: new Date(), respondedAt: null, rejectionReason: '' };
  await complaint.save();
  const h = await recordHistory(complaint, previous ? 'reassigned' : 'assigned', { fromStatus, toStatus: 'ASSIGNED', fromAssignedTo: previous?.name, toAssignedTo: staff.name, remarks: req.body.remarks }, req.user);
  await audit(req, previous ? 'complaint_reassigned' : 'complaint_assigned', 'Complaint', complaint._id, { staff: staff.name });

  await safeNotify(notifyUser, staffUser, { complaint, type: 'assigned', title: `New assignment ${complaint.complaintId}`, message: `"${complaint.title}" has been assigned to you. Please accept or reject it.`, suffix: String(h._id) });
  await safeNotify(notifyUser, complaint.userId, { complaint, type: 'assigned', title: `Complaint ${complaint.complaintId} assigned`, message: `Your complaint was assigned to ${staff.name}.`, suffix: String(h._id) });
  if (previous?.userId) await safeNotify(notifyUser, previous.userId, { complaint, type: 'reassigned', title: `Complaint ${complaint.complaintId} reassigned`, message: 'This complaint is no longer assigned to you.', suffix: String(h._id) });
  res.json({ complaint: await loadFull(complaint._id) });
}

/* ── Staff: accept / reject ──────────────────────────────────────────── */

export async function respondToAssignment(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  const { isAssignedStaff, staff } = await accessFor(req.user, complaint);
  if (!isAssignedStaff) return res.status(403).json({ message: 'This complaint is not assigned to you' });
  if (complaint.assignment.status !== 'PENDING' || complaint.status !== 'ASSIGNED') return res.status(409).json({ message: 'There is no pending assignment to respond to' });
  const { action, reason = '' } = req.body;
  let h;
  if (action === 'accept') {
    complaint.status = 'ACCEPTED'; complaint.assignment.status = 'ACCEPTED'; complaint.assignment.respondedAt = new Date();
    await complaint.save();
    h = await recordHistory(complaint, 'assignment_accepted', { fromStatus: 'ASSIGNED', toStatus: 'ACCEPTED', toAssignedTo: staff.name, remarks: reason }, req.user);
    await safeNotify(notifyAdmins, complaint, { type: 'assignment_accepted', title: `Assignment accepted ${complaint.complaintId}`, message: `${staff.name} accepted ${complaint.complaintId}.`, suffix: String(h._id) });
    await safeNotify(notifyUser, complaint.userId, { complaint, type: 'status_change', title: `Complaint ${complaint.complaintId} accepted`, message: `${staff.name} accepted your complaint and will start work soon.`, suffix: String(h._id) });
  } else {
    Object.assign(complaint, { status: 'UNDER_REVIEW', assignedTo: null, assignedStaffName: '' });
    complaint.assignment = { status: 'NONE', assignedBy: null, assignedAt: null, respondedAt: new Date(), rejectionReason: reason };
    await complaint.save();
    h = await recordHistory(complaint, 'assignment_rejected', { fromStatus: 'ASSIGNED', toStatus: 'UNDER_REVIEW', fromAssignedTo: staff.name, remarks: reason }, req.user);
    await safeNotify(notifyAdmins, complaint, { type: 'assignment_rejected', title: `Assignment rejected ${complaint.complaintId}`, message: `${staff.name} rejected ${complaint.complaintId}: ${reason}`, suffix: String(h._id) });
  }
  await audit(req, `assignment_${action}ed`, 'Complaint', complaint._id);
  res.json({ complaint: await loadFull(complaint._id) });
}

/* ── Status updates ──────────────────────────────────────────────────── */

async function notifyAssignedStaff(complaint, payload) {
  if (!complaint.assignedTo) return;
  const staff = await Staff.findById(complaint.assignedTo).select('userId');
  if (staff?.userId) await safeNotify(notifyUser, staff.userId, { complaint, ...payload });
}

async function applyStatusSideEffects(complaint, from, to, h) {
  if (to === 'CLOSED') {
    await safeNotify(notifyUser, complaint.userId, { complaint, type: 'closed', title: `Complaint ${complaint.complaintId} closed`, message: `Your complaint "${complaint.title}" has been closed.`, suffix: String(h._id) });
    await notifyAssignedStaff(complaint, { type: 'closed', title: `Complaint ${complaint.complaintId} closed`, message: 'This complaint has been closed.', suffix: String(h._id) });
    return;
  }
  if (to === 'RESOLVED') {
    await safeNotify(notifyUser, complaint.userId, { complaint, type: 'resolved', title: `Complaint ${complaint.complaintId} resolved`, message: `Your complaint "${complaint.title}" was marked resolved. Please share your feedback.`, suffix: String(h._id) });
  } else if (to === 'REJECTED') {
    await safeNotify(notifyUser, complaint.userId, { complaint, type: 'status_change', title: `Complaint ${complaint.complaintId} rejected`, message: `Your complaint was rejected${complaint.adminRemarks ? `: ${complaint.adminRemarks}` : '.'}`, suffix: String(h._id) });
  } else {
    await safeNotify(notifyUser, complaint.userId, { complaint, type: 'status_change', title: `Complaint ${complaint.complaintId} update`, message: `Status changed from ${label(from)} to ${label(to)}.`, suffix: String(h._id) });
  }
}

export async function updateStatus(req, res) {
  const { status, remarks = '', resolutionDetails } = req.body;
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  const access = await accessFor(req.user, complaint);
  const isAdmin = access.isAdmin;
  if (!isAdmin && !access.isAssignedStaff) return res.status(403).json({ message: 'You can only update complaints assigned to you' });
  if (!isAdmin && complaint.assignment.status !== 'ACCEPTED') return res.status(409).json({ message: 'Accept the assignment before updating the complaint' });

  const from = complaint.status;
  const table = isAdmin ? ADMIN_TRANSITIONS : STAFF_TRANSITIONS;
  if (!(table[from] || []).includes(status)) return res.status(409).json({ message: `Cannot change status from ${label(from)} to ${label(status)}` });
  if (status === 'REJECTED' && !remarks.trim()) return res.status(400).json({ message: 'A reason is required to reject a complaint' });
  if (resolutionDetails !== undefined) complaint.resolutionDetails = resolutionDetails;
  if (status === 'RESOLVED' && !complaint.resolutionDetails) return res.status(400).json({ message: 'Add resolution notes before marking the complaint resolved' });

  complaint.status = status;
  if (status === 'RESOLVED') complaint.resolvedAt = new Date();
  if (status === 'CLOSED') complaint.closedAt = new Date();
  if (status === 'REJECTED' && isAdmin) complaint.adminRemarks = remarks;
  if (status === 'UNDER_REVIEW' && complaint.assignedTo) { complaint.assignedTo = null; complaint.assignedStaffName = ''; complaint.assignment.status = 'NONE'; }
  await complaint.save();
  const h = await recordHistory(complaint, 'status_change', { fromStatus: from, toStatus: status, remarks }, req.user);
  await audit(req, 'complaint_status_changed', 'Complaint', complaint._id, { from, to: status });
  await applyStatusSideEffects(complaint, from, status, h);
  if (!isAdmin) await safeNotify(notifyAdmins, complaint, { type: 'status_change', title: `Complaint ${complaint.complaintId} updated`, message: `${req.user.name} changed ${complaint.complaintId} to ${label(status)}.`, suffix: String(h._id) });
  res.json({ complaint: await loadFull(complaint._id) });
}

/* ── Resolution notes + evidence ─────────────────────────────────────── */

export async function addResolution(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  const access = await accessFor(req.user, complaint);
  if (!access.isAdmin && !(access.isAssignedStaff && complaint.assignment.status === 'ACCEPTED')) return res.status(403).json({ message: 'You can only add resolution details to complaints you have accepted' });
  if (['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'REJECTED', 'CLOSED', 'RESOLVED'].includes(complaint.status) && !(complaint.status === 'RESOLVED' && access.isAdmin)) return res.status(409).json({ message: `Cannot add resolution details while the complaint is ${label(complaint.status).toLowerCase()}` });
  const evidence = await saveImages(req.files);
  complaint.resolutionDetails = req.body.notes;
  complaint.resolutionEvidence.push(...evidence);
  const markResolved = req.body.markResolved === true || req.body.markResolved === 'true';
  const from = complaint.status;
  if (markResolved && ['ACCEPTED', 'IN_PROGRESS', 'ON_HOLD', 'REOPENED'].includes(from)) { complaint.status = 'RESOLVED'; complaint.resolvedAt = new Date(); }
  try { await complaint.save(); } catch (error) { await removeAll(evidence); throw error; }
  const h = await recordHistory(complaint, 'resolution_added', { fromStatus: from, toStatus: complaint.status, remarks: `${req.body.notes}${evidence.length ? ` (${evidence.length} evidence file${evidence.length > 1 ? 's' : ''})` : ''}` }, req.user);
  await audit(req, 'resolution_added', 'Complaint', complaint._id, { resolved: complaint.status === 'RESOLVED' });
  if (complaint.status === 'RESOLVED') await applyStatusSideEffects(complaint, from, 'RESOLVED', h);
  res.json({ complaint: await loadFull(complaint._id) });
}

/* ── Owner: reopen / close / feedback ────────────────────────────────── */

function canReopen(complaint) {
  if (!['RESOLVED', 'CLOSED'].includes(complaint.status)) return false;
  const at = complaint.resolvedAt || complaint.updatedAt;
  return Date.now() - new Date(at).getTime() <= REOPEN_WINDOW_DAYS * 86400000;
}

export async function reopenComplaint(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  if (String(complaint.userId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the person who submitted this complaint can reopen it' });
  if (!canReopen(complaint)) return res.status(409).json({ message: `Only resolved or closed complaints can be reopened, within ${REOPEN_WINDOW_DAYS} days` });
  const from = complaint.status;
  Object.assign(complaint, { status: 'REOPENED', closedAt: null, resolvedAt: null, assignedTo: null, assignedStaffName: '', dueAt: new Date(Date.now() + SLA_DAYS[complaint.priority] * 86400000) });
  complaint.assignment = { status: 'NONE', assignedBy: null, assignedAt: null, respondedAt: null, rejectionReason: '' };
  complaint.reopenCount += 1;
  await complaint.save();
  const h = await recordHistory(complaint, 'reopened', { fromStatus: from, toStatus: 'REOPENED', remarks: req.body.reason }, req.user);
  await audit(req, 'complaint_reopened', 'Complaint', complaint._id);
  await safeNotify(notifyAdmins, complaint, { type: 'reopened', title: `Complaint ${complaint.complaintId} reopened`, message: `${req.user.name} reopened ${complaint.complaintId}: ${req.body.reason}`, suffix: String(h._id) });
  await safeNotify(notifyUser, req.user, { complaint, type: 'reopened', title: `Complaint ${complaint.complaintId} reopened`, message: 'Your complaint was reopened and sent back for review.', suffix: String(h._id) });
  res.json({ complaint: await loadFull(complaint._id) });
}

export async function closeComplaint(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  if (String(complaint.userId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the submitter can confirm closure' });
  if (complaint.status !== 'RESOLVED') return res.status(409).json({ message: 'Only resolved complaints can be closed' });
  complaint.status = 'CLOSED'; complaint.closedAt = new Date(); await complaint.save();
  const h = await recordHistory(complaint, 'status_change', { fromStatus: 'RESOLVED', toStatus: 'CLOSED', remarks: 'Closed by submitter' }, req.user);
  await audit(req, 'complaint_closed', 'Complaint', complaint._id);
  await safeNotify(notifyAdmins, complaint, { type: 'closed', title: `Complaint ${complaint.complaintId} closed`, message: `${req.user.name} confirmed ${complaint.complaintId} is resolved and closed it.`, suffix: String(h._id) });
  await notifyAssignedStaff(complaint, { type: 'closed', title: `Complaint ${complaint.complaintId} closed`, message: 'The requester confirmed the fix and closed this complaint.', suffix: String(h._id) });
  res.json({ complaint: await loadFull(complaint._id) });
}

export async function submitFeedback(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
  if (String(complaint.userId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the person who submitted this complaint can rate it' });
  if (!['RESOLVED', 'CLOSED'].includes(complaint.status)) return res.status(409).json({ message: 'Feedback can be given once a complaint is resolved' });
  try {
    const feedback = await Feedback.create({ complaintId: complaint._id, userId: req.user._id, staffId: complaint.assignedTo, rating: req.body.rating, comment: req.body.comment || '' });
    const h = await recordHistory(complaint, 'feedback_submitted', { remarks: `Rated ${feedback.rating}/5${feedback.comment ? `: ${feedback.comment}` : ''}` }, req.user);
    await safeNotify(notifyAdmins, complaint, { type: 'feedback_submitted', title: `Feedback on ${complaint.complaintId}`, message: `${req.user.name} rated ${complaint.complaintId} ${feedback.rating}/5.`, suffix: String(h._id) });
    if (complaint.assignedTo) { const staff = await Staff.findById(complaint.assignedTo); if (staff?.userId) await safeNotify(notifyUser, staff.userId, { complaint, type: 'feedback_submitted', title: `Feedback on ${complaint.complaintId}`, message: `The requester rated this complaint ${feedback.rating}/5.`, suffix: String(h._id) }); }
    res.status(201).json({ feedback });
  } catch (error) {
    if (isDuplicateKey(error)) return res.status(409).json({ message: 'You have already submitted feedback for this complaint' });
    throw error;
  }
}
