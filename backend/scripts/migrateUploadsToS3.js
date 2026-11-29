/**
 * One-off, idempotent copy of existing local complaint images into the S3 bucket.
 *
 *   STORAGE_DRIVER=s3 S3_BUCKET=... S3_REGION=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... UPLOAD_DIR=/path/to/old/uploads \
 *   MONGODB_URI=... node scripts/migrateUploadsToS3.js            (add --dry-run to only report)
 *
 * For every attachment / evidence entry whose `storage` is "local": uploads the file (skipped if the object already exists), then
 * marks the entry `storage: "s3"`. Local files are NOT deleted: remove them yourself after verifying the application. Safe to re-run.
 */
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import Complaint from '../models/Complaint.js';
import { uploadDir, driverName, assertStorageConfig, storedExists, putAll } from '../lib/storage.js';

if (driverName() !== 's3') { console.error('Set STORAGE_DRIVER=s3 (and the S3_* variables) first.'); process.exit(1); }
assertStorageConfig();
const dry = process.argv.includes('--dry-run');
await connectDb();
const stats = { files: 0, uploaded: 0, alreadyThere: 0, missingLocally: 0 };
for await (const complaint of Complaint.find({ $or: [{ 'attachments.storage': { $ne: 's3' } }, { 'resolutionEvidence.storage': { $ne: 's3' } }] }).cursor()) {
  for (const list of ['attachments', 'resolutionEvidence']) {
    for (const file of complaint[list]) {
      if (file.storage === 's3') continue;
      stats.files += 1;
      if (await storedExists({ filename: file.filename, storage: 's3' })) { stats.alreadyThere += 1; }
      else {
        let buffer; try { buffer = await fs.readFile(path.join(uploadDir(), path.basename(file.filename))); } catch { stats.missingLocally += 1; console.warn(`missing locally: ${file.filename} (complaint ${complaint.complaintId})`); continue; }
        if (!dry) await putAll([{ filename: file.filename, buffer, mime: file.mimeType }]);
        stats.uploaded += 1;
      }
      if (!dry) file.storage = 's3';
    }
  }
  if (!dry && complaint.isModified()) await complaint.save();
}
console.log(JSON.stringify({ dryRun: dry, ...stats }));
await mongoose.disconnect();
