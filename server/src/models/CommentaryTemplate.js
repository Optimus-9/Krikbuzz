import mongoose from 'mongoose';
// Tiny persistent semantic cache, not one extra document per delivery.
const schema = new mongoose.Schema({
  _id: { type: String, required: true }, // grammar version + delivery fact class
  lines: { type: [String], required: true },
  provider: { type: String, required: true },
  model: { type: String, required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, { versionKey: false });
export const CommentaryTemplate = mongoose.models.CommentaryTemplate || mongoose.model('CommentaryTemplate', schema);
