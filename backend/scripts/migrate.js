import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import { runMigrations } from '../services/migrations.js';
import { migrateRollNumbers } from '../services/rollNumberMigration.js';

await connectDb();
if (process.argv.includes('--dry-run')) {
  // Reports invalid / duplicate / unconvertible records for the enrollment → roll number change without writing anything.
  const report = await migrateRollNumbers({ dryRun: true, log: console.log });
  console.log(JSON.stringify(report, null, 2));
} else {
  await runMigrations();
}
await mongoose.disconnect();
