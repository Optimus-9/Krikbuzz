import mongoose from 'mongoose';

// Subscription URLs are capabilities: never expose them in public responses or logs.
const schema = new mongoose.Schema({
  _id: { type: String, required: true }, // SHA-256 of the endpoint
  userId: { type: String, required: true },
  endpoint: { type: String, required: true },
  keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ userId: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const PushSubscription = mongoose.models.PushSubscription || mongoose.model('PushSubscription', schema);
