import crypto from 'node:crypto';
import express, { Router } from 'express';
import { applyProviderStatus } from '../services/notificationService.js';
import { logger } from '../lib/logger.js';

const router = Router();

/**
 * Twilio signs every callback: base64(HMAC-SHA1(authToken, fullUrl + each POST param name+value, sorted by name)).
 * The URL is the one configured in TWILIO_STATUS_CALLBACK_URL (what Twilio was told to call), never rebuilt from request headers.
 */
export function twilioSignatureValid({ url, params, signature, authToken }) {
  if (!url || !authToken || !signature) return false;
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join('');
  const expected = crypto.createHmac('sha1', authToken).update(data).digest('base64');
  const a = Buffer.from(expected); const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post('/twilio/status', express.urlencoded({ extended: false, limit: '20kb' }), async (req, res, next) => {
  try {
    const url = process.env.TWILIO_STATUS_CALLBACK_URL;
    if (!url || !process.env.TWILIO_AUTH_TOKEN) return res.status(404).json({ message: 'Route not found' });
    const params = Object.fromEntries(Object.entries(req.body || {}).map(([k, v]) => [k, String(v)]));
    if (!twilioSignatureValid({ url, params, signature: req.get('X-Twilio-Signature'), authToken: process.env.TWILIO_AUTH_TOKEN })) {
      logger.warn('twilio status callback with invalid signature', { ip: req.ip });
      return res.status(403).json({ message: 'Invalid signature' });
    }
    const messageId = String(params.MessageSid || params.SmsSid || '');
    if (/^[A-Za-z0-9]{10,64}$/.test(messageId)) await applyProviderStatus(messageId, params.MessageStatus || params.SmsStatus);
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
