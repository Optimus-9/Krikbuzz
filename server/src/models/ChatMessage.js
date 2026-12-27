import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  matchId: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 60 },
  text: { type: String, required: true, maxlength: 280 },
  createdAt: { type: Date, required: true, default: Date.now },
}, { versionKey: false });
schema.index({ matchId: 1, createdAt: -1, _id: -1 });
export const ChatMessage = mongoose.models.ChatMessage || mongoose.model('ChatMessage', schema);
