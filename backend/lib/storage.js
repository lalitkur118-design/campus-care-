import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { logger } from './logger.js';

/**
 * Complaint image storage.
 *   STORAGE_DRIVER=local  (default) files on this server's disk. Development, or ONE production instance (STORAGE_ALLOW_LOCAL=true).
 *   STORAGE_DRIVER=s3     any S3-compatible service (AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO, Backblaze B2 …).
 * The bucket must stay PRIVATE: nothing is ever stored with a public ACL, and every download is authorised by the API first
 * (either streamed by the API, or a short-lived signed URL that is only issued after the authorisation check).
 */
export const uploadDir = () => path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
export const driverName = () => (process.env.STORAGE_DRIVER === 's3' ? 's3' : 'local');
const SAFE_NAME = /^[a-f0-9-]{36}\.(jpg|png|webp)$/;

export function assertStorageConfig() {
  if (driverName() === 's3') {
    const missing = ['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'].filter(k => !process.env[k]);
    if (missing.length) throw new Error(`STORAGE_DRIVER=s3 needs ${missing.join(', ')}`);
  } else if (process.env.NODE_ENV === 'production' && process.env.STORAGE_ALLOW_LOCAL !== 'true') {
    throw new Error('Local file storage is not safe for a multi-instance production deployment. Set STORAGE_DRIVER=s3 (recommended), or set STORAGE_ALLOW_LOCAL=true for a single instance with a persistent disk.');
  }
}

/* ── S3 plumbing ────────────────────────────────────────────────────── */
let ioOverride = null; let realClient = null;
/** Tests inject a fake client for object I/O; signing always uses the real SDK client so signed URLs are genuine. */
export const __setS3ClientForTests = client => { ioOverride = client; };
function realS3() {
  realClient ||= new S3Client({
    region: process.env.S3_REGION, endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', // keeps non-AWS S3 implementations happy
    maxAttempts: 3
  });
  return realClient;
}
const io = () => ioOverride || realS3();
const bucket = () => process.env.S3_BUCKET;
const keyOf = filename => `${process.env.S3_KEY_PREFIX ?? 'complaints/'}${path.basename(filename)}`;
export const signedUrlTtl = () => Math.min(900, Math.max(30, Number(process.env.S3_SIGNED_URL_TTL_SECONDS || 120)));

/* ── Drivers ────────────────────────────────────────────────────────── */
const local = {
  async put(filename, buffer) { await fs.mkdir(uploadDir(), { recursive: true }); await fs.writeFile(path.join(uploadDir(), filename), buffer, { flag: 'wx', mode: 0o640 }); },
  async exists(filename) { return fsSync.existsSync(path.join(uploadDir(), path.basename(filename))); },
  async read(filename) { const p = path.join(uploadDir(), path.basename(filename)); return fsSync.existsSync(p) ? { stream: fsSync.createReadStream(p) } : null; },
  async remove(filename) { await fs.rm(path.join(uploadDir(), path.basename(filename)), { force: true }); },
  async list({ olderThanMs, limit }) {
    let names = []; try { names = await fs.readdir(uploadDir()); } catch { return []; }
    const out = [];
    for (const name of names.filter(n => SAFE_NAME.test(n))) {
      const stat = await fs.stat(path.join(uploadDir(), name)); if (Date.now() - stat.mtimeMs >= olderThanMs) out.push(name);
      if (out.length >= limit) break;
    }
    return out;
  }
};

const s3 = {
  async put(filename, buffer, mime) {
    await io().send(new PutObjectCommand({ Bucket: bucket(), Key: keyOf(filename), Body: buffer, ContentLength: buffer.length, ContentType: mime, CacheControl: 'private, max-age=300', ContentDisposition: 'inline', ...(process.env.S3_SSE === 'AES256' ? { ServerSideEncryption: 'AES256' } : {}) }));
  },
  async exists(filename) {
    try { await io().send(new HeadObjectCommand({ Bucket: bucket(), Key: keyOf(filename) })); return true; }
    catch (error) { if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') return false; throw error; }
  },
  async read(filename) {
    try { const res = await io().send(new GetObjectCommand({ Bucket: bucket(), Key: keyOf(filename) })); return { stream: res.Body }; }
    catch (error) { if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey') return null; throw error; }
  },
  async remove(filename) { await io().send(new DeleteObjectCommand({ Bucket: bucket(), Key: keyOf(filename) })); },
  async list({ olderThanMs, limit }) {
    const prefix = process.env.S3_KEY_PREFIX ?? 'complaints/'; const out = []; let token;
    do {
      const page = await io().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken: token, MaxKeys: Math.min(1000, limit) }));
      for (const obj of page.Contents || []) { const name = obj.Key.slice(prefix.length); if (SAFE_NAME.test(name) && Date.now() - new Date(obj.LastModified).getTime() >= olderThanMs) out.push(name); if (out.length >= limit) return out; }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return out;
  }
};
const driverFor = which => (which === 's3' ? s3 : local);

/* ── Public API ─────────────────────────────────────────────────────── */

/** Stores validated images (all-or-nothing). Throws after removing anything it had already written. */
export async function putAll(items) {
  const written = [];
  try {
    for (const { filename, buffer, mime } of items) { await driverFor(driverName()).put(filename, buffer, mime); written.push(filename); }
  } catch (error) {
    await removeAll(written.map(filename => ({ filename, storage: driverName() })));
    logger.error('upload failed; partial writes rolled back', { driver: driverName(), message: String(error.message || error).slice(0, 200) });
    throw Object.assign(new Error('We could not store the attachment. Please try again.'), { status: 502, expose: true });
  }
}

/** Best-effort delete; a failure is logged and left to the orphan sweeper. */
export async function removeAll(files) {
  await Promise.all(files.map(async f => { try { await driverFor(f.storage || 'local').remove(f.filename); } catch (error) { logger.warn('could not delete stored file', { message: String(error.message || error).slice(0, 160) }); } }));
}

/** Where a stored file can be read from (files created before the switch to S3 stay on disk, so each file records its driver). */
export const readStored = file => driverFor(file.storage || 'local').read(file.filename);
export const storedExists = file => driverFor(file.storage || 'local').exists(file.filename);

/** A short-lived signed URL for an object. Callers MUST authorise the user first. Returns null for local files. */
export async function signedDownloadUrl(file) {
  if ((file.storage || 'local') !== 's3') return null;
  const ttl = signedUrlTtl();
  const url = await getSignedUrl(realS3(), new GetObjectCommand({ Bucket: bucket(), Key: keyOf(file.filename), ResponseContentType: file.mimeType, ResponseContentDisposition: 'inline', ResponseCacheControl: 'private, no-store' }), { expiresIn: ttl });
  return { url, expiresInSeconds: ttl };
}

/** Names of stored objects older than the grace period (candidates for the orphan sweep). */
export const listStored = (which, opts) => driverFor(which).list(opts);
