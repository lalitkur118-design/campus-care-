import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.CLIENT_URL = 'http://localhost:5173,http://localhost:5174';
process.env.TRUST_PROXY = '1'; // lets tests simulate different client IPs with X-Forwarded-For
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-uploads-'));
process.env.LEGACY_EMAIL_DOMAINS = 'recbijnor.ac.in';

const { createApp } = await import('../app.js');
const { setEmailProvider } = await import('../services/emailService.js');
const { setSmsProvider } = await import('../services/smsService.js');
const { flushDeliveries } = await import('../services/notificationService.js');
const { runMigrations } = await import('../services/migrations.js');
export const models = {
  User: (await import('../models/User.js')).default, Staff: (await import('../models/Staff.js')).default, Complaint: (await import('../models/Complaint.js')).default,
  RegistrationRequest: (await import('../models/RegistrationRequest.js')).default, Notification: (await import('../models/Notification.js')).default,
  NotificationDelivery: (await import('../models/NotificationDelivery.js')).default, AuditLog: (await import('../models/AuditLog.js')).default, Feedback: (await import('../models/Feedback.js')).default,
  Department: (await import('../models/Department.js')).default
};
export { flushDeliveries, runMigrations };

export const outbox = { emails: [], sms: [], failEmail: false, failSms: false };
setEmailProvider(async msg => { if (outbox.failEmail) throw new Error('smtp down'); outbox.emails.push(msg); return { messageId: `m${outbox.emails.length}` }; });
setSmsProvider(async msg => { if (outbox.failSms) throw new Error('twilio down'); outbox.sms.push(msg); return { sid: `s${outbox.sms.length}` }; });
export const resetOutbox = () => { outbox.emails.length = 0; outbox.sms.length = 0; outbox.failEmail = false; outbox.failSms = false; };
export const lastCode = (list, to) => { const hit = [...list].reverse().find(m => m.to === to); return hit?.text?.match(/\b(\d{6})\b/)?.[1] || hit?.body?.match(/\b(\d{6})\b/)?.[1]; };

let server; let base;
export async function start() {
  await mongoose.connect(process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/campus-care-test');
  await mongoose.connection.dropDatabase();
  await runMigrations(() => {});
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
}
export async function stop() { await flushDeliveries(); server?.close(); await mongoose.disconnect(); }

export async function api(method, url, { token, body, form, ip, headers: extra } = {}) {
  const headers = { ...extra }; if (ip) headers['X-Forwarded-For'] = ip; if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers, body: payload });
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

let n = 0;
export const uniq = () => { n += 1; return n; };
// 13-digit roll number: 2-digit year + fixed college code 0735 + 7-digit serial (e.g. 2307350130034)
export const roll = k => `230735${String(k).padStart(7, '0')}`;
export const enroll = roll; // old name kept so existing tests keep reading naturally
export const mobile = k => `98${String(10000000 + k).padStart(8, '0')}`;
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
export const imageForm = (fields, files = [], field = 'images', bytes = PNG, type = 'image/png', name = 'pic.png') => {
  const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v);
  for (let i = 0; i < files.length || (typeof files === 'number' && i < files); i += 1) f.append(field, new Blob([bytes], { type }), name);
  return f;
};

export async function makeUser(role, extra = {}) {
  const k = uniq(); const password = 'Passw0rd!x';
  const user = await models.User.create({ name: `${role} ${k}`, collegeId: extra.collegeId || `${role.toUpperCase()}-${k}`, email: `${role}${k}@recb.ac.in`, mobile: `+91${mobile(k)}`, username: `${role}${k}`, role, password: await bcrypt.hash(password, 4), isFirstLogin: false, ...extra });
  let staff = null;
  if (role === 'staff') staff = await models.Staff.create({ userId: user._id, name: user.name, email: user.email, phone: user.mobile, department: 'Electrical' });
  const login = await api('POST', '/auth/login', { body: { identifier: user.username, password } });
  return { user, staff, token: login.data.token, password };
}

export const rawFetch = (p, init) => fetch(base + p, init);
