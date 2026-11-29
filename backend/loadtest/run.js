// Usage: node loadtest/run.js   (server must already be running; see PERFORMANCE_REPORT.md)
import autocannon from 'autocannon';
import { execSync } from 'node:child_process';
const base = process.env.LOAD_BASE || 'http://127.0.0.1:5055';
const duration = Number(process.env.LOAD_SECONDS || 15);
const levels = (process.env.LOAD_LEVELS || '100,250,500,1000').split(',').map(Number);
const pid = process.env.SERVER_PID;
const j = { 'content-type': 'application/json' };
async function token(i) { const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: j, body: JSON.stringify({ identifier: `load${i}`, password: 'LoadTest#123' }) }); return (await r.json()).token; }
const tokens = []; for (let i = 0; i < 20; i += 1) tokens.push(await token(i));
const scenarios = {
  'GET /api/health': () => ({ url: `${base}/api/health` }),
  'GET /api/auth/me (JWT + 2 light queries)': () => ({ requests: tokens.map(t => ({ method: 'GET', path: '/api/auth/me', headers: { authorization: `Bearer ${t}` } })) }),
  'GET /api/complaints/my (list + count)': () => ({ requests: tokens.map(t => ({ method: 'GET', path: '/api/complaints/my?limit=10', headers: { authorization: `Bearer ${t}` } })) }),
  'POST /api/auth/login (bcrypt)': () => ({ requests: [{ method: 'POST', path: '/api/auth/login', headers: j, body: JSON.stringify({ identifier: 'load30', password: 'LoadTest#123' }) }] })
};
const rss = () => { try { return Math.round(Number(execSync(`ps -o rss= -p ${pid}`).toString()) / 1024); } catch { return null; } };
const results = [];
const only = process.env.LOAD_ONLY;
for (const [name, build] of Object.entries(scenarios)) if (!only || name.includes(only)) for (const connections of levels) {
  const before = rss();
  const r = await autocannon({ url: base, connections, duration, timeout: 30, ...build() });
  results.push({ scenario: name, connections, rps: Math.round(r.requests.average), p50: r.latency.p50, p97_5: r.latency.p97_5, p99: r.latency.p99, max: r.latency.max, ok2xx: r['2xx'], non2xx: r.non2xx, errors: r.errors, timeouts: r.timeouts, serverRssMb: `${before}→${rss()}` });
  console.log(JSON.stringify(results.at(-1)));
}
console.log('\n' + JSON.stringify(results));
