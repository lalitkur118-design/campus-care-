import mongoose from 'mongoose';

const otpState = { hash: { type: String, default: null }, expiresAt: { type: Date, default: null }, attempts: { type: Number, default: 0 }, lastSentAt: { type: Date, default: null } };

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  collegeId: { type: String, required: true, trim: true, unique: true, maxlength: 80 },
  rollNumber: { type: String, trim: true, maxlength: 13, unique: true, sparse: true },
  legacyEnrollmentNumber: { type: String, trim: true, maxlength: 40 }, // pre-migration value that is not a valid 13-digit roll number; kept for the admin to resolve
  mobileVerified: { type: Boolean, default: false }, // true only for numbers proven in the past (legacy SMS verification). Registration no longer verifies mobile numbers, so new accounts stay false; gates login by mobile
  department: { type: String, trim: true, maxlength: 120 },
  year: { type: String, trim: true, maxlength: 40 },
  hostel: { type: String, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  mobile: { type: String, trim: true, maxlength: 30, unique: true, sparse: true, set: v => v || undefined },
  username: { type: String, required: true, trim: true, lowercase: true, unique: true, minlength: 3, maxlength: 40 },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ['student', 'faculty', 'staff', 'admin'], default: 'student' },
  isFirstLogin: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
  deletedAt: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 }, // bumped on every password change/reset: tokens carry it, so older sessions die exactly, not 'to the second'
  passwordReset: { type: otpState, select: false, default: () => ({}) },
  resetClaim: { type: String, default: null, select: false } // one-shot claim token for a password reset in progress
}, { timestamps: true });

userSchema.index({ role: 1, isActive: 1 });

export default mongoose.model('User', userSchema);
