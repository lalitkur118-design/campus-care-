/**
 * Emergency recovery for a lost administrator account. Run on the server, never exposed over HTTP.
 *
 *   CONFIRM_ADMIN_RECOVERY=yes ADMIN_PASSWORD='<new temporary password>' ADMIN_USERNAME=admin node scripts/recoverAdmin.js
 *
 * - Refuses to run without CONFIRM_ADMIN_RECOVERY=yes (protects against accidental repetition).
 * - Only an existing admin account is reset (password, unlock, reactivate, force a password change at next login,
 *   clear login locks, revoke old tokens). It never creates an admin and never touches any non-admin account.
 * - If no admin exists at all, use `npm run seed:admin` instead.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { connectRedis, disconnectRedis } from '../lib/redis.js';
import { clearAccountThrottle } from '../lib/loginThrottle.js';

if (process.env.CONFIRM_ADMIN_RECOVERY !== 'yes') { console.error('Refusing to run. Set CONFIRM_ADMIN_RECOVERY=yes to confirm you intend to reset an administrator password.'); process.exit(1); }
const password = process.env.ADMIN_PASSWORD;
if (!password || password.length < 8) { console.error('Set ADMIN_PASSWORD (min 8 characters) to the new temporary password.'); process.exit(1); }
const username = process.env.ADMIN_USERNAME || 'admin';

await connectDb();
const admin = await User.findOne({ username, role: 'admin' });
if (!admin) { console.error(`No admin account with username "${username}". Use "npm run seed:admin" to create the first admin.`); await mongoose.disconnect(); process.exit(2); }
await User.updateOne({ _id: admin._id }, { password: await bcrypt.hash(password, 12), isFirstLogin: true, isActive: true, passwordChangedAt: new Date(), $inc: { tokenVersion: 1 } });
await AuditLog.create({ action: 'admin_recovery', entityType: 'User', entityId: String(admin._id), actorName: 'recovery script', metadata: { username } }).catch(() => {});
// Clears login locks stored in Redis (if configured). Without Redis the locks live in the API process and expire on their own within 30 minutes.
if (await connectRedis()) { await clearAccountThrottle([admin.email, admin.username]).catch(() => {}); await disconnectRedis(); }
console.log(`Admin "${username}" was reset. Sign in with the temporary password and choose a new one immediately.`);
await mongoose.disconnect();
