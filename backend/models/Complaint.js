import mongoose from 'mongoose';
import { CATEGORIES, STATUSES, PRIORITIES } from '../lib/constants.js';

const fileSchema = new mongoose.Schema({
  filename: { type: String, required: true },
  originalName: { type: String, default: '' },
  mimeType: { type: String, required: true },
  size: { type: Number, default: 0 },
  storage: { type: String, enum: ['local', 's3'], default: 'local' }, // which driver holds the bytes (files uploaded before an S3 switch stay local)
  uploadedAt: { type: Date, default: Date.now }
}, { _id: false });

const complaintSchema = new mongoose.Schema({
  complaintId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, enum: CATEGORIES, required: true },
  department: { type: String, trim: true, maxlength: 120, default: '' },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  location: { type: String, trim: true, maxlength: 160 },
  priority: { type: String, enum: PRIORITIES, default: 'medium' },
  status: { type: String, enum: STATUSES, default: 'SUBMITTED' },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
  assignedStaffName: { type: String, trim: true, default: '' },
  assignment: {
    status: { type: String, enum: ['NONE', 'PENDING', 'ACCEPTED', 'REJECTED'], default: 'NONE' },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedAt: { type: Date, default: null },
    respondedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, maxlength: 1000, default: '' }
  },
  attachments: { type: [fileSchema], default: [] },
  resolutionEvidence: { type: [fileSchema], default: [] },
  adminRemarks: { type: String, trim: true, maxlength: 3000, default: '' },
  resolutionDetails: { type: String, trim: true, maxlength: 3000, default: '' },
  resolvedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  reopenCount: { type: Number, default: 0 },
  dueAt: { type: Date, default: null }
}, { timestamps: true });

complaintSchema.index({ userId: 1, createdAt: -1 });
complaintSchema.index({ assignedTo: 1, status: 1 });
complaintSchema.index({ status: 1, createdAt: -1 });
complaintSchema.index({ category: 1 });
complaintSchema.index({ 'attachments.filename': 1 }, { sparse: true });
complaintSchema.index({ 'resolutionEvidence.filename': 1 }, { sparse: true });
complaintSchema.index({ dueAt: 1, status: 1 });

export default mongoose.model('Complaint', complaintSchema);
