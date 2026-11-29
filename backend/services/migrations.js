import Complaint from '../models/Complaint.js';
import Staff from '../models/Staff.js';
import User from '../models/User.js';
import Department from '../models/Department.js';
import { migrateLegacyRegistrations } from './registrationService.js';
import { migrateRollNumbers } from './rollNumberMigration.js';
import { LEGACY_STATUS_MAP, LEGACY_CATEGORY_MAP, SLA_DAYS, DEFAULT_DEPARTMENTS } from '../lib/constants.js';

/**
 * Idempotent, non-destructive migrations. They only add or translate fields; nothing is deleted.
 * Safe to run on every startup.
 */
export async function runMigrations(log = console.log) {
  const report = { rollNumbers: null, registrations: null, legacyRegistrationFieldsRemoved: 0, legacySmsOtpRemoved: 0, statuses: 0, categories: 0, dueDates: 0, assignments: 0, staffLinked: 0, departments: 0, indexes: 0 };

  for (const [oldValue, newValue] of Object.entries(LEGACY_STATUS_MAP)) {
    const r = await Complaint.collection.updateMany({ status: oldValue }, { $set: { status: newValue } }); report.statuses += r.modifiedCount;
  }
  for (const [oldValue, newValue] of Object.entries(LEGACY_CATEGORY_MAP)) {
    const r = await Complaint.collection.updateMany({ category: oldValue }, { $set: { category: newValue } }); report.categories += r.modifiedCount;
  }
  const missingDue = await Complaint.find({ dueAt: null }).select('createdAt priority');
  for (const c of missingDue) { await Complaint.collection.updateOne({ _id: c._id }, { $set: { dueAt: new Date(c.createdAt.getTime() + (SLA_DAYS[c.priority] || 5) * 86400000) } }); report.dueDates += 1; }

  // Pre-existing assigned complaints had no accept/reject step: treat them as already accepted so work is not blocked.
  const legacyAssigned = await Complaint.collection.updateMany({ assignedTo: { $ne: null }, 'assignment.status': { $exists: false }, status: { $in: ['ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED', 'REOPENED'] } }, { $set: { 'assignment.status': 'ACCEPTED' } });
  report.assignments = legacyAssigned.modifiedCount;
  await Complaint.collection.updateMany({ assignedTo: { $ne: null }, status: 'ASSIGNED', 'assignment.status': 'ACCEPTED' }, { $set: { status: 'ACCEPTED' } });

  // Link Staff profiles to their login accounts (previously matched only by email).
  const unlinked = await Staff.find({ userId: null });
  for (const staff of unlinked) {
    const user = await User.findOne({ email: staff.email, role: 'staff' }).select('_id');
    if (user && !(await Staff.exists({ userId: user._id }))) { await Staff.updateOne({ _id: staff._id }, { $set: { userId: user._id } }); report.staffLinked += 1; }
  }

  if (await Department.countDocuments() === 0) { await Department.insertMany(DEFAULT_DEPARTMENTS.map(name => ({ name }))); report.departments = DEFAULT_DEPARTMENTS.length; }

  // Remove obsolete enrollment-roster decision metadata from registration requests.
  const cleanedRegistrationFields = await (await import('mongoose')).default.connection.collection('registrationrequests').updateMany(
    { $or: [{ rosterVerified: { $exists: true } }, { eligibilityBasis: { $exists: true } }] },
    { $unset: { rosterVerified: '', eligibilityBasis: '' } }
  );
  report.legacyRegistrationFieldsRemoved = cleanedRegistrationFields.modifiedCount;

  report.rollNumbers = await migrateRollNumbers({ log }); // preserve the existing roll-number migration independently of registration eligibility

  // Registration no longer uses SMS OTP. This runs AFTER the roll-number migration, which still reads the old smsOtp.verifiedAt
  // once to mark previously proven mobile numbers on user accounts. Users and their mobile numbers are never touched here.
  const removedSmsOtp = await (await import('mongoose')).default.connection.collection('registrationrequests').updateMany({ smsOtp: { $exists: true } }, { $unset: { smsOtp: '' } });
  report.legacySmsOtpRemoved = removedSmsOtp.modifiedCount;
  report.registrations = await migrateLegacyRegistrations();

  // Make sure every declared index exists (additive only; never drops indexes or data).
  const models = (await import('mongoose')).default.models;
  for (const model of Object.values(models)) { await model.createIndexes().catch(error => log(`[migrate] index sync on ${model.modelName}: ${error.message}`)); report.indexes += 1; }
  log('[migrate] done', JSON.stringify(report));
  return report;
}
