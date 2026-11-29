import mongoose from 'mongoose';
import { ROLL_NUMBER_REGEX } from '../lib/validators.js';

/**
 * enrollmentNumber (15 digits) → rollNumber (13 digits: YY + 0735 + 7 digits).
 *
 * Non-destructive and idempotent:
 *  - a value that is a valid 13-digit roll number (and not already used by another record) is moved to `rollNumber`;
 *  - anything else (old 15-digit numbers, malformed values, duplicates) is kept in `legacyEnrollmentNumber` and reported,
 *    because a 15-digit number cannot be converted by guessing. An admin resolves those records (Users → edit College ID).
 *  - no user or registration request is ever deleted; `dryRun` reports what would happen without writing.
 *  - after the field is gone from a collection, its obsolete `enrollmentNumber` index is removed (it would otherwise treat every
 *    record as a duplicate "null"). This is the only index that is ever dropped.
 */
const COLLECTIONS = ['users', 'registrationrequests'];

export async function migrateRollNumbers({ dryRun = false, log = () => {} } = {}) {
  const db = mongoose.connection.db;
  const report = { dryRun, moved: 0, keptAsLegacy: 0, issues: [], indexesDropped: [], mobilesMarkedVerified: 0 };

  for (const name of COLLECTIONS) {
    const col = db.collection(name);
    const docs = await col.find({ enrollmentNumber: { $exists: true } }, { projection: { enrollmentNumber: 1, rollNumber: 1 } }).toArray();
    const claimed = new Set((await col.find({ rollNumber: { $exists: true, $ne: null } }, { projection: { rollNumber: 1 } }).toArray()).map(d => d.rollNumber));
    // Registration requests may legitimately repeat a roll number across history (rejected then retried); only unique-keyed collections can collide.
    const mustBeUnique = name !== 'registrationrequests';
    for (const doc of docs) {
      const value = typeof doc.enrollmentNumber === 'string' ? doc.enrollmentNumber.trim() : '';
      let reason = null;
      if (!ROLL_NUMBER_REGEX.test(value)) reason = /^\d{15}$/.test(value) ? 'old 15-digit enrollment number: cannot be converted automatically' : 'not a valid 13-digit roll number';
      else if (mustBeUnique && claimed.has(value) && doc.rollNumber !== value) reason = 'duplicate roll number';
      if (reason) {
        report.keptAsLegacy += 1; if (report.issues.length < 500) report.issues.push({ collection: name, id: String(doc._id), reason });
        if (!dryRun) await col.updateOne({ _id: doc._id }, { $set: { legacyEnrollmentNumber: String(doc.enrollmentNumber ?? '') }, $unset: { enrollmentNumber: '' } });
      } else {
        report.moved += 1; claimed.add(value);
        if (!dryRun) await col.updateOne({ _id: doc._id }, { $set: { rollNumber: value }, $unset: { enrollmentNumber: '' } });
      }
    }
  }

  // Numbers that were proven by SMS OTP during registration may be used to sign in. Everything else stays unverified.
  const proven = await db.collection('registrationrequests').find({ status: { $in: ['ACTIVATED', 'APPROVED'] }, 'smsOtp.verifiedAt': { $ne: null } }, { projection: { email: 1, mobile: 1 } }).toArray();
  for (const request of proven) {
    const filter = { email: request.email, mobile: request.mobile, role: 'student', mobileVerified: { $ne: true } };
    if (dryRun) report.mobilesMarkedVerified += await db.collection('users').countDocuments(filter);
    else report.mobilesMarkedVerified += (await db.collection('users').updateMany(filter, { $set: { mobileVerified: true } })).modifiedCount;
  }

  if (!dryRun) {
    for (const name of COLLECTIONS) {
      const col = db.collection(name);
      if (await col.countDocuments({ enrollmentNumber: { $exists: true } }) > 0) continue;
      for (const index of await col.indexes().catch(() => [])) {
        if (index.key && Object.keys(index.key).includes('enrollmentNumber')) {
          try { await col.dropIndex(index.name); report.indexesDropped.push(`${name}.${index.name}`); } catch (error) { log(`[migrate] could not drop ${name}.${index.name}: ${error.message}`); }
        }
      }
    }
  }
  log('[migrate] roll numbers', JSON.stringify({ moved: report.moved, keptAsLegacy: report.keptAsLegacy, mobilesMarkedVerified: report.mobilesMarkedVerified, indexesDropped: report.indexesDropped, dryRun }));
  return report;
}
