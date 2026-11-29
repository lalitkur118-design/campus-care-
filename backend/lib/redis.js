import { createClient } from 'redis';
import { logger } from './logger.js';
import { metrics } from './metrics.js';

/**
 * Shared Redis connection (rate limits, login throttling). Configure with REDIS_URL (redis:// or rediss:// for TLS; the password
 * may be part of the URL or set in REDIS_PASSWORD). Without REDIS_URL the app runs in the documented single-instance mode.
 * Offline commands are NOT queued: when Redis is down they fail at once, so callers can apply their failure policy immediately.
 */
let client = null; let connecting = null; let lastLogAt = 0;

export const redisConfigured = () => Boolean(process.env.REDIS_URL);
export const redisClient = () => client;
export const redisReady = () => Boolean(client?.isReady);

function build() {
  const url = process.env.REDIS_URL;
  const c = createClient({
    url,
    password: process.env.REDIS_PASSWORD || undefined,
    socket: { connectTimeout: Number(process.env.REDIS_CONNECT_TIMEOUT_MS || 3000), reconnectStrategy: retries => Math.min(200 * 2 ** Math.min(retries, 6), 10000) + Math.floor(Math.random() * 200), ...(url?.startsWith('rediss://') ? { tls: true } : {}) },
    disableOfflineQueue: true
  });
  c.on('error', error => { // fired on every failed reconnect: log at most once per 30 s, never include the URL (it may hold a password)
    metrics.inc('campus_care_redis_errors_total');
    if (Date.now() - lastLogAt > 30000) { lastLogAt = Date.now(); logger.error('redis error', { message: String(error.message || error).slice(0, 200) }); }
  });
  c.on('ready', () => logger.info('redis ready'));
  return c;
}

/** Creates the client (once) and tries to connect. Resolves true when connected; never throws (the policy decides what a failure means). */
export async function connectRedis() {
  if (!redisConfigured()) return false;
  client ||= build();
  if (client.isReady) return true;
  connecting ||= client.connect().then(() => true).catch(error => { logger.error('redis initial connection failed', { message: String(error.message || error).slice(0, 200) }); return false; }).finally(() => { connecting = null; });
  return connecting;
}

export async function disconnectRedis() {
  if (!client) return;
  try { await client.quit(); } catch { client.destroy?.(); }
  client = null;
}

/** For tests: lets a test point the limiter at its own client. */
export function setRedisClientForTests(c) { client = c; }

export async function pingRedis() {
  if (!client?.isReady) return false;
  try { return (await client.ping()) === 'PONG'; } catch { return false; }
}
