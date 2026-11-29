import crypto from 'node:crypto';
import { redisClient, redisReady, redisConfigured } from './redis.js';
import { logger } from './logger.js';
import { metrics } from './metrics.js';

/**
 * Login throttling that cannot be used to lock someone else out.
 *
 *  1. Every attempt first RESERVES a slot (atomic increment) before the password is checked, so a burst of parallel guesses
 *     cannot slip past the limit. A successful login refunds the slot.
 *  2. Per (account + IP): LOGIN_ATTEMPT_LIMIT attempts per window; the next one starts a temporary, progressive delay
 *     (1 min, 5 min, 15 min, 30 min …). It is keyed by IP, so an attacker's failures only slow the attacker down.
 *  3. Per account across all IPs: a high ceiling (LOGIN_ACCOUNT_CEILING per window) against distributed guessing. It is a fixed
 *     window that expires on its own, and IPs that have signed in to this account before ("known") are exempt, so the owner is
 *     not locked out by strangers.
 *  4. Nothing here is permanent, nothing is stored on the user record, and a completed password reset clears the account's locks.
 * Counters live in Redis when REDIS_URL is set (shared by every instance), otherwise in this process.
 */
const cfg = () => ({
  limit: Number(process.env.LOGIN_ATTEMPT_LIMIT || 5),
  windowMs: Number(process.env.LOGIN_WINDOW_MS || 15 * 60 * 1000),
  delaysSec: (process.env.LOGIN_LOCK_DELAYS_SEC || '60,300,900,1800').split(',').map(Number).filter(n => n > 0),
  ceiling: Number(process.env.LOGIN_ACCOUNT_CEILING || 25),
  levelTtlMs: 24 * 60 * 60 * 1000,
  knownTtlMs: 30 * 24 * 60 * 60 * 1000
});

/* ── key/value backends ─────────────────────────────────────────────── */
const mem = new Map();
const memLive = key => { const e = mem.get(key); if (!e) return null; if (e.expiresAt <= Date.now()) { mem.delete(key); return null; } return e; };
const memory = {
  async incr(key, ttlMs) { const e = memLive(key); if (!e) { mem.set(key, { value: 1, expiresAt: Date.now() + ttlMs }); return 1; } e.value += 1; return e.value; },
  async decr(key) { const e = memLive(key); if (!e) return 0; e.value = Math.max(0, e.value - 1); return e.value; },
  async get(key) { const e = memLive(key); return e ? String(e.value) : null; },
  async pttl(key) { const e = memLive(key); return e ? e.expiresAt - Date.now() : -2; },
  async set(key, value, ttlMs) { mem.set(key, { value, expiresAt: Date.now() + ttlMs }); },
  async del(key) { mem.delete(key); },
  async expire(key, ttlMs) { const e = memLive(key); if (e) e.expiresAt = Date.now() + ttlMs; }
};
const INCR_LUA = "local h=redis.call('INCR',KEYS[1]); if h==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return h";
const DECR_LUA = "local v=redis.call('GET',KEYS[1]); if v and tonumber(v)>0 then return redis.call('DECR',KEYS[1]) end; return 0";
const redisKv = {
  incr: (key, ttlMs) => redisClient().eval(INCR_LUA, { keys: [key], arguments: [String(ttlMs)] }),
  decr: key => redisClient().eval(DECR_LUA, { keys: [key] }),
  get: key => redisClient().get(key),
  pttl: key => redisClient().pTTL(key),
  set: (key, value, ttlMs) => redisClient().set(key, String(value), { PX: ttlMs }),
  del: key => redisClient().del(key),
  expire: (key, ttlMs) => redisClient().pExpire(key, ttlMs)
};
let lastWarn = 0;
// Redis first; if it fails, the same operation runs against process memory so throttling keeps working (per instance) instead of vanishing.
const kv = new Proxy({}, { get: (_, op) => async (...args) => {
  if (redisConfigured() && redisReady()) {
    try { return await redisKv[op](...args); } catch (error) {
      metrics.inc('campus_care_login_throttle_store_errors_total');
      if (Date.now() - lastWarn > 30000) { lastWarn = Date.now(); logger.warn('login throttle store unavailable; using per-instance fallback', { message: String(error.message || error).slice(0, 160) }); }
    }
  } else if (redisConfigured() && Date.now() - lastWarn > 30000) { lastWarn = Date.now(); logger.warn('login throttle: redis not ready; using per-instance fallback'); }
  return memory[op](...args);
} });

const prefix = () => `${process.env.REDIS_KEY_PREFIX || 'cc:'}lt:`;
const digest = value => crypto.createHash('sha256').update(String(value).trim().toLowerCase().slice(0, 200)).digest('hex').slice(0, 32);
const keys = (identifier, ip) => { const a = digest(identifier); const i = digest(ip || 'unknown'); const p = prefix(); return { count: `${p}c:${a}:${i}`, lock: `${p}l:${a}:${i}`, level: `${p}v:${a}:${i}`, global: `${p}g:${a}`, known: `${p}k:${a}:${i}`, reset: `${p}r:${a}` }; };

const blocked = (retryAfterSec, reason) => ({ allowed: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterSec)), reason });

/**
 * Reserve an attempt. Returns { allowed: true } or { allowed: false, retryAfterSec, reason, newlyLocked? }.
 * The identifier is used as given (also when no such account exists), so the answer never reveals whether an account exists.
 */
export async function beginLogin(identifier, ip) {
  const c = cfg(); const k = keys(identifier, ip);
  const lockedAt = await kv.get(k.lock);
  if (lockedAt) {
    const resetAt = Number(await kv.get(k.reset) || 0);
    if (Number(lockedAt) > resetAt) return blocked((await kv.pttl(k.lock)) / 1000, 'ip_account');
    await Promise.all([kv.del(k.lock), kv.del(k.count), kv.del(k.level)]); // the lock predates a password reset: forget it completely
  }
  const known = Boolean(await kv.get(k.known));
  const count = await kv.incr(k.count, c.windowMs);
  if (count > c.limit) {
    // Exactly one request (the one that crosses the limit) starts the lock and escalates the level; parallel stragglers just see the
    // lock. The counter is kept (and made to expire together with the lock) so stragglers cannot slip through a freshly reset counter.
    if (count === c.limit + 1) {
      const level = await kv.incr(k.level, c.levelTtlMs);
      const delay = c.delaysSec[Math.min(level, c.delaysSec.length) - 1] || 60;
      await kv.set(k.lock, Date.now(), delay * 1000); await kv.expire(k.count, delay * 1000);
      metrics.inc('campus_care_login_locks_total', { scope: 'ip_account' });
      return { ...blocked(delay, 'ip_account'), newlyLocked: true };
    }
    const remaining = await kv.pttl(k.lock);
    return blocked((remaining > 0 ? remaining : (c.delaysSec[0] || 60) * 1000) / 1000, 'ip_account');
  }
  const globalCount = await kv.incr(k.global, c.windowMs);
  if (globalCount > c.ceiling && !known) {
    await kv.decr(k.count);
    metrics.inc('campus_care_login_locks_total', { scope: 'account_ceiling' });
    return { ...blocked((await kv.pttl(k.global)) / 1000, 'account'), newlyLocked: globalCount === c.ceiling + 1 };
  }
  return { allowed: true, known };
}

/** Successful sign-in: refund the reservation, forget this IP's failures, and remember the IP as a known location for the account. */
export async function loginSucceeded(identifier, ip) {
  const c = cfg(); const k = keys(identifier, ip);
  await Promise.all([kv.del(k.count), kv.del(k.lock), kv.del(k.level), kv.decr(k.global), kv.set(k.known, '1', c.knownTtlMs)]);
}

/** A completed password reset proves ownership: every lock on the account stops applying. */
export async function clearAccountThrottle(identifiers) {
  const list = [...new Set([identifiers].flat().filter(Boolean))];
  await Promise.all(list.flatMap(id => { const k = keys(id, ''); return [kv.set(k.reset, Date.now(), cfg().levelTtlMs), kv.del(k.global)]; }));
}

export const __resetLoginThrottleMemory = () => mem.clear();
