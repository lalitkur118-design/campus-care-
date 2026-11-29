import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  complaintId: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', default: null },
  type: { type: String, required: true, trim: true, maxlength: 60 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  isRead: { type: Boolean, default: false },
  readAt: { type: Date, default: null },
  eventId: { type: String, required: true, unique: true, trim: true, maxlength: 240 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  // Legacy summary flags, kept in sync from NotificationDelivery for backwards compatibility.
  emailSent: { type: Boolean, default: false },
  emailError: { type: String, trim: true, default: '' },
  smsSent: { type: Boolean, default: false },
  smsError: { type: String, trim: true, default: '' }
}, { timestamps: true });

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1 });

export default mongoose.model('Notification', notificationSchema);
