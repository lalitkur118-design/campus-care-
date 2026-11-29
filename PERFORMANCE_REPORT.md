# Campus Care: performance report

**Bottom line: the 1,000-concurrent-user target is NOT demonstrated.** The load tests below were executed (100, 250, 500 and 1,000 connections), but the only database available in the build sandbox was FerretDB on SQLite, which is far slower than MongoDB Atlas for these queries. The results show what the *application layer* does and where the stand-in database saturates. They are not evidence of production capacity, in either direction. Repeat the run against your real Atlas cluster and hosting before making any capacity claim.

> **Note:** these figures were taken before the Redis rate limiter and S3 storage were added, with rate limiting disabled. Re-run them on your real stack.

## Setup (what was actually run)

| Item | Value |
|---|---|
| Tool | autocannon 9 (`backend/loadtest/run.js`), 10 s per level, one fresh API process per scenario |
| Machine | 2 vCPU / 8 GB sandbox. **API, FerretDB and the load generator all shared those 2 CPUs.** |
| Database | FerretDB 1.24 (SQLite backend) on localhost, 50 users + 1,000 complaints (`loadtest/seed.js`) |
| API | `NODE_ENV=development`, rate limiting disabled (`RATE_LIMIT_DISABLED=true`; this switch is ignored in production), no email/SMS providers configured, pool 30 |
| Users | 20 pre-issued JWTs rotated across requests (not 1,000 distinct users) |
| Not measured | CPU % per process, MongoDB server metrics, connection-pool saturation counters (only API process RSS was sampled) |
| Caveat | The login scenario targets a user whose password was hashed at bcrypt cost 4 by the seed script; real accounts use cost 12 (about 256× more CPU per hash), so real login throughput will be much lower |

## Results

| Scenario | Conn. | Req/s | p50 ms | p97.5 ms | p99 ms | Max ms | 2xx | Non-2xx / errors |
|---|---|---|---|---|---|---|---|---|
| `GET /api/health` (no DB) | 100 | 5,113 | 17 | 39 | 46 | 649 | 51,123 | 0 |
| | 250 | 6,048 | 38 | 68 | 76 | 127 | 60,471 | 0 |
| | 500 | 5,621 | 82 | 150 | 162 | 174 | 56,206 | 0 |
| | 1,000 | 4,949 | 172 | 255 | 264 | 9,972 | 49,484 | 0 |
| `GET /api/auth/me` (JWT + 2 light queries) | 100 | 605 | 144 | 309 | 362 | 532 | 6,054 | 0 |
| | 250 | 766 | 310 | 451 | 496 | 550 | 7,658 | 0 |
| | 500 | 820 | 571 | 2,487 | 3,656 | 4,494 | 8,204 | 0 |
| | 1,000 | 706 | 746 | 7,715 | 9,560 | 10,152 | 7,061 | 0 |
| `GET /api/complaints/my` (list + count) | 100 | 3 | 6,649 | 10,013 | 10,013 | 10,013 | 33 | 0 |
| | 250 / 500 / 1,000 | 0 | n/a | n/a | n/a | n/a | 0 completed in 10 s | 0 recorded (requests still queued when the run ended) |
| `POST /api/auth/login` (bcrypt cost 4) | 100 | 107 | 811 | 1,850 | 2,354 | 3,905 | 1,070 | 0 |
| | 250 | 119 | 1,916 | 2,646 | 2,972 | 4,046 | 1,192 | 0 |
| | 500 | 100 | 3,955 | 4,649 | 4,836 | 5,507 | 1,000 | 0 |
| | 1,000 | 100 | 6,917 | 8,299 | 8,605 | 9,012 | 1,000 | 0 |

API process memory (RSS) stayed between 110 and 300 MB in every run.

## What this shows

* **No errors or crashes** at any level, and no non-2xx responses in any run. Latency grows with the queue, as expected on 2 shared CPUs.
* **Application layer without the database** (health): about 5,000 req/s, p99 under 270 ms even with 1,000 connections, on a machine that was also running the load generator and the database.
* **Anything that touches the database is limited by the stand-in database here.** A micro-benchmark with the API out of the loop showed FerretDB/SQLite takes ~150 ms for a bare `countDocuments` on a 1,000-document collection, with or without a matching index (about 3 ms for simple `_id` lookups). That fixed cost is why `/complaints/my` collapses to ~3 req/s and then fails to complete at 250+ connections in 10 s. MongoDB/Atlas serves such indexed queries in single-digit milliseconds, so this number must not be read as the app's limit, but it also means **the real figure is unknown**.
* **Login is CPU-bound by design** (bcrypt). With cost 12, expect roughly 4–5 logins/s per CPU core (estimate, not measured); 1,000 users logging in within the same few seconds (e.g. start of a class) would queue. Plan for this by running several API instances and, if needed, extending the 8 h token lifetime so users log in less often.

## Improvements made for scale (not individually benchmarked)

Connection pool settings (`MONGODB_MAX_POOL`, default 30), indexes on every query path (complaints by user/assignee/status/category/due date, notifications by user, deliveries by status/retry time), pagination everywhere, bounded request body and upload sizes, email/SMS sent in the background with retry rather than inside requests, graceful shutdown, structured JSON logging, health check with DB state, code-split frontend (the public landing bundle is about 237 kB / 73 kB gzip; signed-in pages load on demand).

## Known bottlenecks to address before relying on 1,000 users

1. Run the same scripts against Atlas (M10+) and the real host; record p95/p99, CPU and Atlas metrics.
2. Run **at least two API instances** behind a load balancer. The login rate limiter is per-process, so move it to a shared store when you scale out.
3. Remove `countDocuments` from hot list endpoints if Atlas metrics show it matters (e.g. cursor-style pagination).
4. Measure real bcrypt-cost-12 login throughput on the production CPU size.

## Reproduce

```bash
cd backend
MONGODB_URI=mongodb://…/campus-care-load npm run loadtest:seed     # refuses any DB name without "load"
MONGODB_URI=… JWT_SECRET=<32+ chars> RATE_LIMIT_DISABLED=true NODE_ENV=development PORT=5055 npm start &
SERVER_PID=<pid> LOAD_BASE=http://127.0.0.1:5055 LOAD_SECONDS=15 npm run loadtest
# LOAD_LEVELS=100,250,500,1000 (default), LOAD_ONLY="GET /api/health" to run one scenario
```
Restart the API between scenarios; a saturated queue from one scenario otherwise bleeds into the next (this happened in the first pass and is why each scenario ran on a fresh process).
