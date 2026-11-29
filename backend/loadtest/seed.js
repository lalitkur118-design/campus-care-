// Seeds a throw-away database for load tests. Refuses to run against anything that is not clearly a load-test DB.
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { runMigrations } from '../services/migrations.js';
import User from '../models/User.js';
import Complaint from '../models/Complaint.js';

const uri = process.env.MONGODB_URI || '';
if (!/load/i.test(uri)) { console.error('Refusing to seed: MONGODB_URI must contain "load" in the database name.'); process.exit(1); }
await mongoose.connect(uri); await mongoose.connection.dropDatabase(); await runMigrations(() => {});
const password = await bcrypt.hash('LoadTest#123', 4);
const users = [];
for (let i = 0; i < 50; i += 1) users.push({ name: `Load ${i}`, collegeId: `2307350000${String(i).padStart(5, '0')}`, email: `load${i}@recb.ac.in`, mobile: `+9198${String(20000000 + i)}`, username: `load${i}`, role: 'student', password, isFirstLogin: false });
const created = await User.insertMany(users);
const docs = [];
for (const [i, u] of created.entries()) for (let j = 0; j < 20; j += 1) docs.push({ complaintId: `CC-LOAD-${i}-${j}`, userId: u._id, category: 'Mess', title: `Load complaint ${j}`, description: 'Synthetic complaint for the load test run.', location: 'Mess', department: 'Mess', status: 'SUBMITTED', priority: 'low', dueAt: new Date(Date.now() + 5 * 86400000) });
await Complaint.insertMany(docs);
console.log(`seeded ${created.length} users, ${docs.length} complaints`); await mongoose.disconnect();
