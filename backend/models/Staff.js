import mongoose from 'mongoose';

const staffSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', unique: true, sparse: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  phone: { type: String, trim: true, maxlength: 30 },
  department: { type: String, trim: true, maxlength: 120 },
  designation: { type: String, trim: true, maxlength: 120 },
  specialization: { type: String, trim: true, maxlength: 120 },
  isActive: { type: Boolean, default: true },
  removedAt: { type: Date, default: null }
}, { timestamps: true });

staffSchema.index({ department: 1 });
staffSchema.index({ isActive: 1 });

export default mongoose.model('Staff', staffSchema);
