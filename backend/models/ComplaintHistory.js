import mongoose from 'mongoose';

const complaintHistorySchema = new mongoose.Schema({
  complaintId: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', required: true, index: true },
  action: { type: String, required: true, trim: true },
  fromStatus: { type: String, trim: true },
  toStatus: { type: String, trim: true },
  fromAssignedTo: { type: String, trim: true },
  toAssignedTo: { type: String, trim: true },
  remarks: { type: String, trim: true, maxlength: 3000, default: '' },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  performedByName: { type: String, trim: true, default: '' },
  performedByRole: { type: String, trim: true, default: '' }
}, { timestamps: true });

complaintHistorySchema.index({ complaintId: 1, createdAt: 1 });

export default mongoose.model('ComplaintHistory', complaintHistorySchema);
