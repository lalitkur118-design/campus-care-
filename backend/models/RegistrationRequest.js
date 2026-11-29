import mongoose from 'mongoose';

const otp = { hash: { type: String, default: null, select: false }, expiresAt: { type: Date, default: null }, attempts: { type: Number, default: 0 }, lastSentAt: { type: Date, default: null }, sends: { type: Number, default: 0 }, verifiedAt: { type: Date, default: null } };

const schema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true },
  rollNumber: { type: String, required: true, trim: true },
  legacyEnrollmentNumber: { type: String, trim: true },
  mobile: { type: String, required: true, trim: true },
  branch: { type: String, trim: true, maxlength: 120, default: '' },
  academicYear: { type: String, trim: true, maxlength: 40, default: '' },
  passwordHash: { type: String, required: true, select: false },
  emailOtp: { type: otp, default: () => ({}) },
  // PENDING_APPROVAL and APPROVED belong to the retired admin-approval workflow; the migration converts them.
  status: { type: String, enum: ['PENDING_VERIFICATION', 'ACTIVATED', 'REJECTED'], default: 'PENDING_VERIFICATION' },
  activationStartedAt: { type: Date, default: null },
  activationToken: { type: String, default: null, select: false }, // unique per claim; only the holder may finish activation
  activatedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '', maxlength: 1000 },
  reviewedAt: { type: Date, default: null },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

// Only one in-flight request per email / roll number.
const inflight = { status: 'PENDING_VERIFICATION' };
schema.index({ email: 1 }, { unique: true, partialFilterExpression: inflight });
schema.index({ rollNumber: 1 }, { unique: true, partialFilterExpression: inflight });
schema.index({ status: 1, createdAt: -1 });

export default mongoose.model('RegistrationRequest', schema);
