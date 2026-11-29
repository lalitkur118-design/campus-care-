import 'dotenv/config';
import dns from 'node:dns';

dns.setServers(['8.8.8.8', '8.8.4.4']);
import bcrypt from 'bcryptjs';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import User from './models/User.js';
import { runMigrations } from './services/migrations.js';
import mongoose from 'mongoose';
import { startRetryWorker, stopRetryWorker, flushDeliveries } from './services/notificationService.js';
import { startMaintenance, stopMaintenance, runMaintenance } from './services/maintenance.js';
import { logger } from './lib/logger.js';
import { emailConfigured } from './services/emailService.js';
import { smsConfigured } from './services/smsService.js';
import { assertRateLimitConfig } from './lib/limiters.js';
import { assertStorageConfig } from './lib/storage.js';
import { connectRedis, disconnectRedis, redisConfigured } from './lib/redis.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  logger.error('JWT_SECRET must be set to a random string of at least 32 characters.');
  process.exit(1);
}
try { assertRateLimitConfig(); assertStorageConfig(); } catch (error) { logger.error(error.message); process.exit(1); }

async function seedAdmin() {
  const existing = await User.findOne({ role: 'admin' });
  if (existing) { logger.info('seed: admin account already exists'); return; }
  const { ADMIN_USERNAME: username = 'admin', ADMIN_PASSWORD: password, ADMIN_EMAIL: email = 'admin@campus.local' } = process.env;
  if (!password || password.length < 8) { logger.warn('seed: no admin exists. Set ADMIN_PASSWORD (min 8 chars) or run "npm run seed:admin"'); return; }
  await User.create({ name: 'Campus Care Administrator', collegeId: 'ADMIN-001', department: 'Administration', email, username, password: await bcrypt.hash(password, 12), role: 'admin', isFirstLogin: true });
  logger.info('seed: admin created; change the password after first login', { username });
}

const port = Number(process.env.PORT || 5000);
connectDb()
  .then(async () => {
    if (redisConfigured()) { const ok = await connectRedis(); if (!ok) logger.error('redis unavailable at startup; rate limits fall back to per-instance counting until it recovers'); }
  })
  .then(() => runMigrations(msg => logger.info(msg)))
  .then(() => seedAdmin().catch(err => logger.error('admin seed failed', { message: err.message })))
  .then(() => runMaintenance().catch(err => logger.error('maintenance failed', { message: err.message })))
  .then(() => {
    startRetryWorker(); startMaintenance();
    logger.info('config', { email: emailConfigured(), sms: smsConfigured(), note: 'registration and password-reset codes use email only; SMS (Twilio) is optional and used only for complaint notifications' });
    const server = createApp().listen(port, () => logger.info('Campus Care API running', { port }));
    let stopping = false;
    const stop = signal => {
      if (stopping) return; stopping = true;
      logger.info('shutting down', { signal });
      stopRetryWorker(); stopMaintenance();
      const force = setTimeout(() => process.exit(1), 15000); force.unref();
      server.close(async () => { await flushDeliveries(); await disconnectRedis(); await mongoose.disconnect(); process.exit(0); });
    };
    process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'));
    process.on('unhandledRejection', reason => logger.error('unhandled rejection', { message: String(reason?.message || reason) }));
  })
  .catch(error => { logger.error('startup failed', { message: error.message }); process.exit(1); });
