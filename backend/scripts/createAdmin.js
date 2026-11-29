import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import User from '../models/User.js';

const username = process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD;
if (!password || password.length < 8) { console.error('Set ADMIN_PASSWORD (min 8 chars) in the environment first.'); process.exit(1); }
const email = process.env.ADMIN_EMAIL || 'admin@campus.local';

await connectDb();
const existing = await User.findOne({ username });
if (existing) {
  console.log(`Admin "${username}" already exists`);
} else {
  await User.create({ name: 'Campus Care Administrator', collegeId: 'ADMIN-001', department: 'Administration', email, username, password: await bcrypt.hash(password, 12), role: 'admin', isFirstLogin: true });
  console.log(`Admin "${username}" created. Change the password after first login.`);
}
await mongoose.disconnect();
