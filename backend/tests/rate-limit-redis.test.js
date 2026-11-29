// Uses a real Redis when available (REDIS_TEST_URL to override). Without Redis, only these integration checks are skipped.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createClient } from 'redis';

const PREFIX = `cctest${Date.now()}:`;
process.env.NODE_ENV = 'test'; process.env.RATE_LIMIT_DISABLED = 'false';
process.env.REDIS_URL = process.env.REDIS_TEST_URL || 'redis://127.0.0.1:6379'; process.env.REDIS_KEY_PREFIX = PREFIX;
process.env.REDIS_COMMAND_TIMEOUT_MS = '500';

const raw = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 800, reconnectStrategy: false } });
let redisAvailable = false;
try { await raw.connect(); redisAvailable = true; } catch { raw.destroy(); }
const { connectRedis, disconnectRedis, redisClient, redisReady } = await import('../lib/redis.js');
if (redisAvailable) redisAvailable = await connectRedis();
const { makeLimiter, buildStore, assertRateLimitConfig } = await import('../lib/limiters.js');
const { beginLogin, __resetLoginThrottleMemory } = await import('../lib/loginThrottle.js');
const redisTest = (name, fn) => test(name, { skip: redisAvailable ? false : 'Redis is not available; start Redis or set REDIS_TEST_URL to run this integration check' }, fn);

after(async () => {
  if (raw.isReady) {
    for await (const keys of raw.scanIterator({ MATCH: `${PREFIX}*`, COUNT: 200 })) { for (const k of [keys].flat()) await raw.del(k); }
    await raw.quit();
  }
  await disconnectRedis();
});

// Each call builds an independent "API instance": its own Express app, limiter and fallback memory. Only Redis connects them.
function instance({ name, limit, critical = true }) {
  const app = express(); app.set('trust proxy', 1);
  app.use(makeLimiter({ name, windowMs: 60000, limit, critical, store: buildStore(name, critical) }));
  app.get('/x', (req, res) => res.json({ ok: true }));
  const server = app.listen(0); return { url: `http://127.0.0.1:${server.address().port}/x`, close: () => server.close() };
}
const hit = (inst, ip) => fetch(inst.url, { headers: { 'X-Forwarded-For': ip } }).then(r => r.status);

redisTest('limits are shared between instances', async () => {
  const [a, b] = [instance({ name: 'shared', limit: 5 }), instance({ name: 'shared', limit: 5 })];
  const statuses = [];
  for (let i = 0; i < 3; i += 1) statuses.push(await hit(a, '203.0.113.1'));
  for (let i = 0; i < 3; i += 1) statuses.push(await hit(b, '203.0.113.1'));
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429], 'five requests in total across both instances, then blocked');
  assert.equal(await hit(a, '203.0.113.2'), 200, 'a different IP has its own budget');
  assert.ok((await raw.keys(`${PREFIX}rl:shared:*`)).length >= 2, 'counters really live in Redis');
  a.close(); b.close();
});

redisTest('policies are independent (login vs reset) and parallel bursts are counted exactly', async () => {
  const login = instance({ name: 'p_login', limit: 3 }); const reset = instance({ name: 'p_reset', limit: 3 });
  const burst = await Promise.all(Array.from({ length: 20 }, () => hit(login, '203.0.113.9')));
  assert.equal(burst.filter(s => s === 200).length, 3); assert.equal(burst.filter(s => s === 429).length, 17);
  assert.equal(await hit(reset, '203.0.113.9'), 200, 'exhausting one policy does not consume another');
  login.close(); reset.close();
});

redisTest('login throttle state is shared: a lock created by one instance blocks the next one', async () => {
  const id = 'victim@recb.ac.in';
  let last; for (let i = 0; i < 6; i += 1) last = await beginLogin(id, '198.51.100.7');
  assert.equal(last.allowed, false); assert.equal(last.newlyLocked, true);
  __resetLoginThrottleMemory(); // a different process would have empty local memory
  const other = await beginLogin(id, '198.51.100.7');
  assert.equal(other.allowed, false, 'the second instance sees the lock through Redis'); assert.ok(other.retryAfterSec > 0);
  assert.ok((await raw.keys(`${PREFIX}lt:*`)).length > 0);
});

redisTest('Redis outage: protection falls back to per-instance counting and is never silently disabled', async () => {
  const inst = instance({ name: 'outage', limit: 3 });
  assert.equal(await hit(inst, '203.0.113.20'), 200);
  await redisClient().disconnect(); assert.equal(redisReady(), false);
  const statuses = []; for (let i = 0; i < 5; i += 1) statuses.push(await hit(inst, '203.0.113.21'));
  assert.deepEqual(statuses, [200, 200, 200, 429, 429], 'local fallback still enforces the limit');
  // login throttle keeps working too
  let r; for (let i = 0; i < 7; i += 1) r = await beginLogin('outage-user', '198.51.100.30');
  assert.equal(r.allowed, false);
  inst.close();
});

test('fail-closed mode: critical limiters refuse with 503 while Redis is down; non-critical ones still limit locally', async () => {
  process.env.RATE_LIMIT_FAIL_MODE = 'closed';
  try {
    const critical = instance({ name: 'closed_crit', limit: 3, critical: true }); const general = instance({ name: 'closed_gen', limit: 2, critical: false });
    assert.equal(await hit(critical, '203.0.113.40'), 503);
    assert.deepEqual([await hit(general, '203.0.113.41'), await hit(general, '203.0.113.41'), await hit(general, '203.0.113.41')], [200, 200, 429]);
    critical.close(); general.close();
  } finally { delete process.env.RATE_LIMIT_FAIL_MODE; }
});

redisTest('recovery: once Redis is back, shared counting resumes without a restart', async () => {
  assert.equal(await connectRedis(), true);
  const inst = instance({ name: 'recover', limit: 2 });
  const statuses = []; for (let i = 0; i < 3; i += 1) statuses.push(await hit(inst, '203.0.113.50'));
  assert.deepEqual(statuses, [200, 200, 429]);
  assert.ok((await raw.keys(`${PREFIX}rl:recover:*`)).length >= 1);
  inst.close();
});

test('production refuses to start without Redis unless single-instance mode is chosen deliberately', () => {
  const saved = { ...process.env };
  try {
    process.env.NODE_ENV = 'production'; delete process.env.REDIS_URL; delete process.env.RATE_LIMIT_ALLOW_MEMORY;
    assert.throws(() => assertRateLimitConfig(), /REDIS_URL is required/);
    process.env.RATE_LIMIT_ALLOW_MEMORY = 'true'; assert.doesNotThrow(() => assertRateLimitConfig());
    process.env.REDIS_URL = 'redis://x'; delete process.env.RATE_LIMIT_ALLOW_MEMORY; assert.doesNotThrow(() => assertRateLimitConfig());
  } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});
