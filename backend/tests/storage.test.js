import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { start, stop, api, models, makeUser, imageForm, PNG } from './helpers.js';
import { __setS3ClientForTests, assertStorageConfig, uploadDir } from '../lib/storage.js';
import { cleanupOrphanUploads } from '../services/uploadCleanup.js';
import { runMaintenance } from '../services/maintenance.js';

// A tiny in-memory S3 that records every command, so we can inspect exactly what the app asks storage to do.
const bucket = new Map(); const calls = []; let failPutAfter = Infinity; let puts = 0;
const fakeS3 = { async send(cmd) {
  const name = cmd.constructor.name; const i = cmd.input; calls.push({ name, input: i });
  if (name === 'PutObjectCommand') { if (puts++ >= failPutAfter) throw Object.assign(new Error('S3 is down'), { name: 'ServiceUnavailable' }); bucket.set(i.Key, { body: Buffer.from(i.Body), type: i.ContentType, modified: new Date() }); return {}; }
  if (name === 'GetObjectCommand') { const o = bucket.get(i.Key); if (!o) throw Object.assign(new Error('nope'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } }); const { Readable } = await import('node:stream'); return { Body: Readable.from([o.body]) }; }
  if (name === 'HeadObjectCommand') { if (!bucket.has(i.Key)) throw Object.assign(new Error('nope'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }); return {}; }
  if (name === 'DeleteObjectCommand') { bucket.delete(i.Key); return {}; }
  if (name === 'ListObjectsV2Command') return { Contents: [...bucket].filter(([k]) => k.startsWith(i.Prefix)).map(([Key, o]) => ({ Key, LastModified: o.modified })), IsTruncated: false };
  throw new Error(`unexpected ${name}`);
} };

let student; let other; let admin; let staff;
const body = { category: 'Library', title: 'Broken light', description: 'The reading room light flickers constantly.', location: 'Library', department: 'Electrical', priority: 'low' };
before(async () => {
  Object.assign(process.env, { STORAGE_DRIVER: 's3', S3_BUCKET: 'campus-care-test', S3_REGION: 'ap-south-1', S3_ACCESS_KEY_ID: 'AKIATESTTESTTESTTEST', S3_SECRET_ACCESS_KEY: 'secretsecretsecretsecretsecretsecret12', S3_SIGNED_URL_TTL_SECONDS: '120' });
  __setS3ClientForTests(fakeS3);
  await start(); [student, other, admin, staff] = [await makeUser('student'), await makeUser('student'), await makeUser('admin'), await makeUser('staff')];
});
after(async () => { delete process.env.STORAGE_DRIVER; __setS3ClientForTests(null); await stop(); });

const create = (files = 1, token = student.token, bytes, type, name) => api('POST', '/complaints', { token, form: imageForm(body, files, 'images', bytes, type, name) });

test('images go to the private bucket under random server-generated keys, and never to local disk', async () => {
  bucket.clear(); calls.length = 0; const before = fs.readdirSync(uploadDir()).length;
  const res = await create(2); assert.equal(res.status, 201);
  const files = res.data.complaint.attachments;
  assert.equal(files.length, 2); assert.ok(files.every(f => f.storage === 's3' && /^[a-f0-9-]{36}\.png$/.test(f.filename)));
  assert.equal(bucket.size, 2); assert.ok([...bucket.keys()].every(k => /^complaints\/[a-f0-9-]{36}\.png$/.test(k)), 'random keys under the prefix; the client filename is never used');
  assert.equal(fs.readdirSync(uploadDir()).length, before, 'nothing written to the local disk');
  const put = calls.find(c => c.name === 'PutObjectCommand').input;
  assert.equal(put.ContentType, 'image/png'); assert.equal(put.ACL, undefined, 'no public ACL is ever set'); assert.match(put.CacheControl, /private/);
});

test('signed URLs are issued only after authorisation, are short-lived and bound to one object', async () => {
  const c = (await create(1)).data.complaint; const f = c.attachments[0];
  const url = `/complaints/${c._id}/files/${f.filename}/url`;
  assert.equal((await api('GET', url)).status, 401, 'anonymous');
  assert.equal((await api('GET', url, { token: other.token })).status, 403, 'another student');
  assert.equal((await api('GET', url, { token: staff.token })).status, 403, 'unassigned staff');
  assert.equal((await api('GET', `/complaints/${c._id}/files/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}.png/url`, { token: student.token })).status, 404, 'a file that is not on this complaint');
  const own = await api('GET', url, { token: student.token });
  assert.equal(own.status, 200); assert.equal(own.headers.get('cache-control'), 'no-store');
  const u = new URL(own.data.url);
  assert.equal(u.host, 'campus-care-test.s3.ap-south-1.amazonaws.com'); assert.equal(u.pathname, `/complaints/${f.filename}`);
  assert.equal(u.searchParams.get('X-Amz-Expires'), '120'); assert.ok(u.searchParams.get('X-Amz-Signature')); assert.equal(u.searchParams.get('X-Amz-Credential').startsWith('AKIATESTTESTTESTTEST/'), true);
  assert.ok(!own.data.url.includes('secretsecret'), 'the secret key is never part of the URL');
  assert.equal((await api('GET', url, { token: admin.token })).status, 200, 'admin');
  // another complaint's file cannot be fetched through this complaint
  const c2 = (await create(1, other.token)).data.complaint;
  assert.equal((await api('GET', `/complaints/${c._id}/files/${c2.attachments[0].filename}/url`, { token: student.token })).status, 404);
});

test('the streaming endpoint still authorises, and serves from the bucket', async () => {
  const c = (await create(1)).data.complaint; const f = c.attachments[0];
  assert.equal((await api('GET', `/complaints/${c._id}/files/${f.filename}`, { token: other.token })).status, 403);
  const ok = await api('GET', `/complaints/${c._id}/files/${f.filename}`, { token: student.token });
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'image/png'); assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  bucket.delete(`complaints/${f.filename}`);
  assert.equal((await api('GET', `/complaints/${c._id}/files/${f.filename}`, { token: student.token })).status, 404, 'missing object is a clean 404');
});

test('validation: signature, declared type, size, count and executables are refused before anything is stored', async () => {
  bucket.clear();
  const script = Buffer.from('<script>alert(1)</script>'.repeat(5));
  assert.equal((await create(1, student.token, script, 'image/png', 'evil.png')).status, 400, 'text pretending to be PNG');
  assert.equal((await create(1, student.token, Buffer.from('MZ\x90\x00'.repeat(30)), 'image/png', 'a.exe')).status, 400, 'executable');
  assert.equal((await create(1, student.token, PNG, 'image/jpeg', 'lie.jpg')).status, 400, 'declared type must match the real bytes');
  assert.equal((await create(1, student.token, PNG, 'application/x-msdownload', 'x.png')).status, 400);
  assert.equal((await create(5)).status, 400, 'too many files');
  assert.equal((await create(1, student.token, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))).status, 400, 'over 5 MB');
  assert.equal(bucket.size, 0, 'nothing reached the bucket');
});

test('a storage outage creates no broken complaint and rolls back partial uploads', async () => {
  bucket.clear(); const complaintsBefore = await models.Complaint.countDocuments();
  puts = 0; failPutAfter = 1; // first file stored, second fails
  const res = await create(3); failPutAfter = Infinity;
  assert.equal(res.status, 502); assert.match(res.data.message, /could not store/i); assert.ok(!JSON.stringify(res.data).includes('S3 is down'), 'provider error text is not leaked');
  assert.equal(bucket.size, 0, 'the file that was already written was deleted again');
  assert.equal(await models.Complaint.countDocuments(), complaintsBefore, 'no complaint without its attachments');
});

test('abandoned uploads are removed only when old enough and unreferenced', async () => {
  bucket.clear();
  const kept = (await create(1)).data.complaint.attachments[0].filename;
  const mk = (name, ageH) => bucket.set(`complaints/${name}`, { body: Buffer.from('x'), type: 'image/png', modified: new Date(Date.now() - ageH * 3600000) });
  const oldOrphan = '11111111-1111-4111-8111-111111111111.png'; const freshOrphan = '22222222-2222-4222-8222-222222222222.png'; const oldReferenced = kept;
  mk(oldOrphan, 48); mk(freshOrphan, 1); bucket.get(`complaints/${oldReferenced}`).modified = new Date(Date.now() - 72 * 3600000);
  assert.equal(await cleanupOrphanUploads(), 1);
  assert.ok(!bucket.has(`complaints/${oldOrphan}`)); assert.ok(bucket.has(`complaints/${freshOrphan}`), 'recent upload may still be attaching'); assert.ok(bucket.has(`complaints/${oldReferenced}`), 'referenced files are never deleted');
  mk('33333333-3333-4333-8333-333333333333.png', 30);
  assert.equal((await runMaintenance()).orphanUploads, 1, 'also runs as part of the scheduled maintenance');
});

test('configuration check: S3 needs credentials; local disk is refused in production unless chosen deliberately', () => {
  const saved = { ...process.env };
  try {
    delete process.env.S3_BUCKET; assert.throws(() => assertStorageConfig(), /S3_BUCKET/); process.env.S3_BUCKET = 'b'; assert.doesNotThrow(() => assertStorageConfig());
    process.env.STORAGE_DRIVER = 'local'; process.env.NODE_ENV = 'production'; delete process.env.STORAGE_ALLOW_LOCAL;
    assert.throws(() => assertStorageConfig(), /not safe for a multi-instance/); process.env.STORAGE_ALLOW_LOCAL = 'true'; assert.doesNotThrow(() => assertStorageConfig());
  } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});
