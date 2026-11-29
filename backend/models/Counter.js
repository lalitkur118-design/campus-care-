import mongoose from 'mongoose';

const schema = new mongoose.Schema({ _id: { type: String }, seq: { type: Number, default: 0 } });
export async function nextSequence(key) {
  // Concurrent first-time upserts can race on the unique _id; a retry then increments the existing document.
  for (let attempt = 0; ; attempt += 1) {
    try {
      const doc = await mongoose.model('Counter').findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { new: true, upsert: true });
      return doc.seq;
    } catch (error) { if (error.code !== 11000 || attempt >= 5) throw error; }
  }
}
export default mongoose.model('Counter', schema);
