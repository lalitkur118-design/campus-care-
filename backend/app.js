
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import crypto from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';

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
import { logger, runWithRequest } from './lib/logger.js';
import { metrics } from './lib/metrics.js';
import { redisConfigured, redisReady } from './lib/redis.js';
import { driverName } from './lib/storage.js';
import NotificationDelivery from './models/NotificationDelivery.js';

/**
 * TRUST_PROXY must describe exactly how many proxies sit in front
 * of the app. Do not use blanket "true".
 */
export function parseTrustProxy(value) {
  if (
    value === undefined ||
    value === '' ||
    value === 'false' ||
    value === '0'
  ) {
    return false;
  }

  if (/^\d+$/.test(value)) {
    return Number(value);
  }

  if (value === 'true') {
    throw new Error(
      'TRUST_PROXY=true is not allowed. Use the exact proxy hop count, e.g. 1.'
    );
  }

  return value.split(',').map(v => v.trim()).filter(Boolean);
}

const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();

let queueCache = { at: 0, counts: {} };

async function deliveryQueue() {
  if (Date.now() - queueCache.at < 15000) {
    return queueCache.counts;
  }

  const counts = {};

  for (const status of [
    'QUEUED',
    'PROCESSING',
    'FAILED',
    'PERMANENTLY_FAILED'
  ]) {
    counts[status] = await NotificationDelivery.countDocuments({ status });
  }

  queueCache = { at: Date.now(), counts };
  return counts;
}

const tokenOk = (given, expected) => {
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));

  return (
    a.length === b.length &&
    crypto.timingSafeEqual(a, b)
  );
};

function normalizeOrigin(origin) {
  try {
    const url = new URL(origin);

    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

export function createApp() {
  const app = express();

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const frontendDist = path.resolve(__dirname, '../dist');

  // Trust only the configured proxy hops.
  const proxy = parseTrustProxy(process.env.TRUST_PROXY);

  if (proxy !== false) {
    app.set('trust proxy', proxy);
  }

  // Request correlation ID.
  app.use((req, res, next) => {
    const incoming = req.headers['x-request-id'];

    req.id =
      typeof incoming === 'string' &&
      /^[\w.-]{8,64}$/.test(incoming)
        ? incoming
        : crypto.randomUUID();

    res.set('X-Request-Id', req.id);

    runWithRequest(req.id, next);
  });

  // Request metrics.
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();

    res.on('finish', () => {
      const route = req.route?.path
        ? `${req.baseUrl || ''}${req.route.path}`
        : 'unmatched';

      const labels = {
        method: req.method,
        route: route.replace(/[a-f0-9]{24}/g, ':id'),
        status: `${Math.floor(res.statusCode / 100)}xx`
      };

      metrics.inc('campus_care_http_requests_total', labels);

      metrics.observe(
        'campus_care_http_request_duration_seconds',
        {
          method: req.method,
          route: labels.route
        },
        Number(process.hrtime.bigint() - start) / 1e9
      );
    });

    next();
  });

  // Security headers.
  app.use(helmet());

  // Production origin allowlist.
  const allowedOrigins = (
    process.env.CLIENT_URL ||
    'http://localhost:5173,http://localhost:5174'
  )
    .split(',')
    .map(value => normalizeOrigin(value.trim()))
    .filter(Boolean);

  // CORS applies to API routes only.
  // Frontend static assets are same-origin and do not need CORS.
  app.use('/api', cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      const normalized = normalizeOrigin(origin);

      if (normalized && allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }

      return callback(
        Object.assign(new Error('Origin not allowed'), {
          status: 403
        })
      );
    },
    credentials: false
  }));

  // HTTPS enforcement.
  if (process.env.FORCE_HTTPS === 'true') {
    app.use((req, res, next) => {
      if (req.secure || req.path === '/api/health') {
        return next();
      }

      return res.status(426).json({
        message: 'HTTPS is required'
      });
    });
  }

  // HTTP request logging.
  if (process.env.NODE_ENV !== 'test') {
    morgan.token('ip', req => req.ip);

    app.use(
      morgan(
        (tokens, req, res) =>
          JSON.stringify({
            time: new Date().toISOString(),
            level: 'info',
            msg: 'http',
            requestId: req.id,
            method: tokens.method(req, res),
            path: tokens.url(req, res).split('?')[0],
            status: Number(tokens.status(req, res)),
            ms: Number(tokens['response-time'](req, res)),
            ip: tokens.ip(req)
          }),
        {
          skip: req => req.path === '/api/health'
        }
      )
    );
  }

  // Do not cache authentication responses.
  app.use('/api/auth', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // API rate limiting.
  app.use('/api', apiLimiter());

  // Request parsing.
  app.use(express.json({ limit: '4mb' }));
  app.use(blockOperatorKeys);

  // Health endpoint.
  app.get('/api/health', (req, res) => {
    if (dbReady()) {
      return res.json({
        status: 'ok',
        db: 'up',
        uptime: Math.round(process.uptime())
      });
    }

    return res.status(503).json({
      status: 'degraded',
      db: 'down'
    });
  });

  // Readiness endpoint.
  app.get('/api/ready', (req, res) => {
    const db = dbReady();

    const redis = redisConfigured()
      ? (redisReady() ? 'up' : 'down')
      : 'not_configured';

    res.status(db ? 200 : 503).json({
      ready: db,
      db: db ? 'up' : 'down',
      redis,
      rateLimitStore: redis === 'up' ? 'shared' : 'per-instance',
      storage: driverName()
    });
  });

  // Metrics endpoint.
  app.get('/api/metrics', async (req, res, next) => {
    try {
      if (!process.env.METRICS_TOKEN) {
        return res.status(404).json({
          message: 'Route not found'
        });
      }

      const authorization = req.headers.authorization || '';

      if (
        !tokenOk(
          authorization.replace(/^Bearer /, ''),
          process.env.METRICS_TOKEN
        )
      ) {
        return res.status(401).json({
          message: 'Authentication required'
        });
      }

      const mem = process.memoryUsage();

      metrics.set(
        'campus_care_process_uptime_seconds',
        Math.round(process.uptime())
      );

      metrics.set('campus_care_process_rss_bytes', mem.rss);
      metrics.set('campus_care_process_heap_used_bytes', mem.heapUsed);

      metrics.set(
        'campus_care_event_loop_delay_p99_seconds',
        loopDelay.percentile(99) / 1e9
      );

      loopDelay.reset();

      metrics.set('campus_care_db_up', dbReady() ? 1 : 0);
      metrics.set('campus_care_redis_up', redisReady() ? 1 : 0);

      if (dbReady()) {
        const counts = await deliveryQueue();

        for (const [status, count] of Object.entries(counts)) {
          metrics.set(
            'campus_care_deliveries',
            count,
            { status }
          );
        }
      }

      res.type('text/plain; version=0.0.4').send(metrics.render());
    } catch (error) {
      next(error);
    }
  });

  // Webhooks.
  app.use('/api/webhooks', webhookRoutes);

  // Application API routes.
  app.use('/api/auth', authRoutes);
  app.use('/api/admin/users', userRoutes);
  app.use('/api/admin/staff', staffRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/departments', departmentRoutes);
  app.use('/api/complaints', complaintRoutes);
  app.use('/api/notifications', notificationRoutes);

  // Serve frontend static assets.
  app.use(express.static(frontendDist, {
    index: false,
    fallthrough: true
  }));

  // React Router fallback.
  app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return next();
    }

    res.sendFile(
      path.join(frontendDist, 'index.html'),
      error => {
        if (error) next(error);
      }
    );
  });

  // API and other unmatched requests.
  app.use((req, res) => {
    res.status(404).json({
      message: 'Route not found'
    });
  });

  // Central error handler.
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (
      error.status &&
      (error.status < 500 || error.expose)
    ) {
      return res.status(error.status).json({
        message:
          error.type === 'entity.parse.failed'
            ? 'Invalid JSON'
            : error.message
      });
    }

    if (error.name === 'ValidationError') {
      return res.status(400).json({
        message:
          Object.values(error.errors || {})[0]?.message ||
          'Invalid data'
      });
    }

    if (error.name === 'CastError') {
      return res.status(400).json({
        message: 'Invalid identifier'
      });
    }

    logger.error('unhandled error', {
      path: req.path,
      method: req.method,
      name: error.name,
      message: error.message
    });

    return res.status(500).json({
      message: 'Something went wrong',
      requestId: req.id
    });
  });

  return app;
}
