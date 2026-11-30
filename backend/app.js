import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import complaintRoutes from './routes/complaintRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import departmentRoutes from './routes/departmentRoutes.js';
import { blockOperatorKeys } from './lib/http.js';
import { apiLimiter } from './lib/limiters.js';
import { dbReady } from './config/db.js';
import crypto from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { logger, runWithRequest } from './lib/logger.js';
import { metrics } from './lib/metrics.js';
import { redisConfigured, redisReady } from './lib/redis.js';
import { driverName } from './lib/storage.js';
import NotificationDelivery from './models/NotificationDelivery.js';

/**
 * TRUST_PROXY must describe exactly how many proxies sit in front of the app, because a wrongly trusted
 * X-Forwarded-For header lets anyone spoof their IP and walk around the rate limits.
 * Accepted: a hop count ("1"), "loopback", "linklocal", "uniquelocal", or a comma list of IPs/CIDRs. Blanket "true" is refused.
 */
export function parseTrustProxy(value) {
  if (value === undefined || value === '' || value === 'false' || value === '0') return false;
  if (/^\d+$/.test(value)) return Number(value);
  if (value === 'true') throw new Error('TRUST_PROXY=true trusts every proxy header and is not allowed. Use the number of proxies in front of the app (e.g. 1).');
  return value.split(',').map(v => v.trim()).filter(Boolean);
}

const loopDelay = monitorEventLoopDelay({ resolution: 20 }); loopDelay.enable();
let queueCache = { at: 0, counts: {} };
async function deliveryQueue() { // cached: a scrape every few seconds must not become a database load of its own
  if (Date.now() - queueCache.at < 15000) return queueCache.counts;
  const counts = {};
  for (const status of ['QUEUED', 'PROCESSING', 'FAILED', 'PERMANENTLY_FAILED']) counts[status] = await NotificationDelivery.countDocuments({ status });
  queueCache = { at: Date.now(), counts }; return counts;
}
const tokenOk = (given, expected) => { const a = Buffer.from(String(given)); const b = Buffer.from(String(expected)); return a.length === b.length && crypto.timingSafeEqual(a, b); };

export function createApp() {
  const app = express();
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const frontendDist = path.resolve(__dirname, '../dist');  
  // Correlation id: honour a well-formed id from the proxy/client, otherwise create one. It is returned in X-Request-Id and stamped on every log line.
  app.use((req, res, next) => {
    const incoming = req.headers['x-request-id'];
    req.id = typeof incoming === 'string' && /^[\w.-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.set('X-Request-Id', req.id);
    runWithRequest(req.id, next);
  });
  app.use((req, res, next) => { // low-cardinality request metrics (matched route pattern, never the raw URL)
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched';
      const labels = { method: req.method, route: route.replace(/[a-f0-9]{24}/g, ':id'), status: `${Math.floor(res.statusCode / 100)}xx` };
      metrics.inc('campus_care_http_requests_total', labels);
      metrics.observe('campus_care_http_request_duration_seconds', { method: req.method, route: labels.route }, Number(process.hrtime.bigint() - start) / 1e9);
    });
    next();
  });
  const proxy = parseTrustProxy(process.env.TRUST_PROXY);
  if (proxy !== false) app.set('trust proxy', proxy);
  // Vite uses 5173 by default and automatically falls back to 5174 when 5173 is busy.
  // Production must set CLIENT_URL to its exact deployed frontend origin(s).
  const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173,http://localhost:5174').split(',').map(o => o.trim()).filter(Boolean);
  app.use(helmet());
  app.use(cors({ origin: (origin, cb) => (!origin || allowedOrigins.includes(origin) ? cb(null, true) : cb(Object.assign(new Error('Origin not allowed'), { status: 403 }))), credentials: false }));
  if (process.env.FORCE_HTTPS === 'true') {
    app.use((req, res, next) => (req.secure || req.path === '/api/health' ? next() : res.status(426).json({ message: 'HTTPS is required' })));
  }
  if (process.env.NODE_ENV !== 'test') {
    morgan.token('ip', req => req.ip);
    app.use(morgan((tokens, req, res) => JSON.stringify({ time: new Date().toISOString(), level: 'info', msg: 'http', requestId: req.id, method: tokens.method(req, res), path: tokens.url(req, res).split('?')[0], status: Number(tokens.status(req, res)), ms: Number(tokens['response-time'](req, res)), ip: tokens.ip(req) }), { skip: req => req.path === '/api/health' }));
  }
  app.use('/api/auth', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }); // never let a proxy or browser cache credentials-related responses
  app.use('/api', apiLimiter());
  app.use(express.json({ limit: '4mb' }));
  app.use(blockOperatorKeys);

  app.get('/api/health', (req, res) => (dbReady() ? res.json({ status: 'ok', db: 'up', uptime: Math.round(process.uptime()) }) : res.status(503).json({ status: 'degraded', db: 'down' })));
  // Readiness: can this instance serve traffic right now? Redis being down degrades protection to per-instance limits but does not stop the service.
  app.get('/api/ready', (req, res) => {
    const db = dbReady(); const redis = redisConfigured() ? (redisReady() ? 'up' : 'down') : 'not_configured';
    res.status(db ? 200 : 503).json({ ready: db, db: db ? 'up' : 'down', redis, rateLimitStore: redis === 'up' ? 'shared' : 'per-instance', storage: driverName() });
  });
  // Metrics (Prometheus text format). Disabled unless METRICS_TOKEN is set; then it needs "Authorization: Bearer <token>".
  app.get('/api/metrics', async (req, res, next) => {
    try {
      if (!process.env.METRICS_TOKEN) return res.status(404).json({ message: 'Route not found' });
      if (!tokenOk((req.headers.authorization || '').replace(/^Bearer /, ''), process.env.METRICS_TOKEN)) return res.status(401).json({ message: 'Authentication required' });
      const mem = process.memoryUsage();
      metrics.set('campus_care_process_uptime_seconds', Math.round(process.uptime())); metrics.set('campus_care_process_rss_bytes', mem.rss); metrics.set('campus_care_process_heap_used_bytes', mem.heapUsed);
      metrics.set('campus_care_event_loop_delay_p99_seconds', loopDelay.percentile(99) / 1e9); loopDelay.reset();
      metrics.set('campus_care_db_up', dbReady() ? 1 : 0); metrics.set('campus_care_redis_up', redisReady() ? 1 : 0);
      if (dbReady()) for (const [status, count] of Object.entries(await deliveryQueue())) metrics.set('campus_care_deliveries', count, { status });
      res.type('text/plain; version=0.0.4').send(metrics.render());
    } catch (error) { next(error); }
  });
  app.use('/api/webhooks', webhookRoutes); // provider callbacks: authenticated by signature, not by JWT
  app.use('/api/auth', authRoutes);
  app.use('/api/admin/users', userRoutes);
  app.use('/api/admin/staff', staffRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/departments', departmentRoutes);
  app.use('/api/complaints', complaintRoutes);
  app.use('/api/notifications', notificationRoutes);
  // Serve React frontend in production
  app.use(express.static(frontendDist));

app.get(/.*/, (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return next();
  }

  res.sendFile(path.join(frontendDist, 'index.html'));
});
  app.use((req, res) => res.status(404).json({ message: 'Route not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error.status && (error.status < 500 || error.expose)) return res.status(error.status).json({ message: error.type === 'entity.parse.failed' ? 'Invalid JSON' : error.message });
    if (error.name === 'ValidationError') return res.status(400).json({ message: Object.values(error.errors || {})[0]?.message || 'Invalid data' });
    if (error.name === 'CastError') return res.status(400).json({ message: 'Invalid identifier' });
    logger.error('unhandled error', { path: req.path, method: req.method, name: error.name, message: error.message });
    res.status(500).json({ message: 'Something went wrong', requestId: req.id }); // the id lets support find the log line; no internals are exposed
  });
  return app;
}
