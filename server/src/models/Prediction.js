import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  matchId: { type: String, required: true },
  cycle: { type: Number, required: true },
  cycleStartSeq: { type: Number, required: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true },
  userId: { type: String, required: true },
  name: { type: String, required: true },
  bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
  status: { type: String, enum: ['pending', 'settled', 'void'], default: 'pending' },
  points: { type: Number, default: 0 },
  actualRuns: { type: Number, default: null },
  actualBucket: { type: String, default: null },
}, { timestamps: true, versionKey: false });
schema.index({ matchId: 1, innings: 1, over: 1, userId: 1 }, { unique: true });
schema.index({ matchId: 1, status: 1, cycle: 1, innings: 1, over: 1 });
export const Prediction = mongoose.model('Prediction', schema);
