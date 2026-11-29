import { body, param, query, validationResult } from 'express-validator';
import { escapeRegex } from './validators.js';

export { body, param, query, escapeRegex };

export function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  const first = errors.array()[0];
  return res.status(400).json({ message: first.msg && first.msg !== 'Invalid value' ? first.msg : `Invalid ${first.path}`, errors: errors.array().map(e => ({ field: e.path, message: e.msg })) });
}
export const validate = (...checks) => [...checks, handleValidation];
export const idParam = (name = 'id') => param(name).isMongoId().withMessage('Invalid id');

export function pageParams(req, defaultLimit = 20, maxLimit = 100) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(req.query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}
export function pageMeta(total, { page, limit }) { return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }; }

// Rejects request keys that look like MongoDB operators ($where, a.b) to block NoSQL injection.
export function blockOperatorKeys(req, res, next) {
  const bad = value => {
    if (!value || typeof value !== 'object') return false;
    return Object.keys(value).some(k => k.startsWith('$') || k.includes('.') || bad(value[k]));
  };
  if (bad(req.body) || bad(req.query) || bad(req.params)) return res.status(400).json({ message: 'Invalid request data' });
  next();
}
