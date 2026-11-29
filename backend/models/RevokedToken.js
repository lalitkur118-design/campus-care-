import mongoose from 'mongoose';

// Tokens revoked by logout. The TTL index removes each entry once the token would have expired anyway.
const schema = new mongoose.Schema({ jti: { type: String, required: true, unique: true }, expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } } });
export default mongoose.model('RevokedToken', schema);
