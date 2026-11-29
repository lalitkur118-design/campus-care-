import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { putAll, driverName } from './storage.js';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 4;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES, fields: 20, fieldSize: 20000 } });

// Detect real image type from magic bytes; never trust client mimetype or extension.
export function sniffImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

export function acceptImages(field) {
  return (req, res, next) => upload.array(field, MAX_FILES)(req, res, err => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 5 MB or smaller' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `You can attach up to ${MAX_FILES} images` : 'Invalid upload';
    res.status(400).json({ message });
  });
}

// Validates and persists req.files; returns attachment descriptors or throws {status,message}.
// Every file is checked BEFORE anything is stored, and storing is all-or-nothing, so a bad file never leaves partial uploads behind.
export async function saveImages(files = []) {
  const items = files.map(f => {
    const type = sniffImage(f.buffer);
    if (!type) throw Object.assign(new Error('Only JPEG, PNG or WebP images are allowed'), { status: 400 });
    // The declared MIME type must agree with what the bytes really are (a PNG declared as JPEG, or text declared as an image, is refused).
    const declared = String(f.mimetype || '').toLowerCase().replace('image/jpg', 'image/jpeg');
    if (declared !== type.mime) throw Object.assign(new Error('The file type does not match its contents'), { status: 400 });
    return { f, type, filename: `${crypto.randomUUID()}.${type.ext}`, buffer: f.buffer, mime: type.mime };
  });
  await putAll(items);
  const storage = driverName();
  return items.map(({ f, type, filename }) => ({ filename, originalName: path.basename(f.originalname || 'image').replace(/[^\w.\- ]/g, '_').slice(0, 120), mimeType: type.mime, size: f.size, storage }));
}
