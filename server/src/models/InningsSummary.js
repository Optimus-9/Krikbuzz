import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  matchId: { type: String, required: true },
  innings: { type: Number, required: true },
  asOfSeq: { type: Number, required: true },
  lead: { type: String, required: true },
  highlightIds: { type: [String], required: true },
  provider: { type: String, required: true },
  model: { type: String, required: true },
  createdAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ createdAt: 1 });
export const InningsSummary = mongoose.models.InningsSummary || mongoose.model('InningsSummary', schema);
