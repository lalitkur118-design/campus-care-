import mongoose from 'mongoose';

/**
 * Delivery lifecycle:
 *   QUEUED → PROCESSING (leased by one worker) → ACCEPTED (provider took the message; SMTP 250 / Twilio "queued")
 *   ACCEPTED → DELIVERED (only when the provider confirms, e.g. Twilio status callback)
 *   PROCESSING → FAILED (transient, retried with backoff) → … → PERMANENTLY_FAILED (permanent error or retries exhausted)
 * ACCEPTED is NOT "delivered": a carrier can still drop an accepted SMS.
 */
export const DELIVERY_STATUSES = ['QUEUED', 'PROCESSING', 'ACCEPTED', 'DELIVERED', 'FAILED', 'PERMANENTLY_FAILED', 'SKIPPED'];

const schema = new mongoose.Schema({
  eventKey: { type: String, required: true, unique: true, maxlength: 260 }, // idempotency key: one row per (event, channel)
  notificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Notification', default: null },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  channel: { type: String, enum: ['email', 'sms'], required: true },
  to: { type: String, required: true },
  subject: { type: String, default: '' },
  body: { type: String, required: true },
  link: { type: String, default: '' },
  status: { type: String, enum: [...DELIVERY_STATUSES, 'PENDING', 'SENT'], default: 'QUEUED' }, // PENDING/SENT only exist until the migration relabels them
  attempts: { type: Number, default: 0 },
  lastError: { type: String, default: '' },
  errorKind: { type: String, enum: ['', 'transient', 'permanent', 'exhausted', 'crashed'], default: '' },
  providerMessageId: { type: String, default: '' },
  providerStatus: { type: String, default: '' },
  leaseOwner: { type: String, default: '' },
  leaseToken: { type: String, default: '' }, // unique per claim; only its holder may record the outcome
  leaseExpiresAt: { type: Date, default: null },
  lastAttemptAt: { type: Date, default: null },
  acceptedAt: { type: Date, default: null },
  deliveredAt: { type: Date, default: null },
  nextRetryAt: { type: Date, default: null }
}, { timestamps: true });

schema.index({ status: 1, nextRetryAt: 1 });
schema.index({ status: 1, leaseExpiresAt: 1 });
schema.index({ status: 1, createdAt: 1 });
schema.index({ notificationId: 1 });
schema.index({ providerMessageId: 1 }, { sparse: true });

export default mongoose.model('NotificationDelivery', schema);
