import {
  Delivery,
  fromDeliveryDocument,
  toDeliveryDocument,
} from '../models/Delivery.js';

/**
 * MongoDB-backed append-only delivery repository.
 * Accepts an optional Mongoose model override for isolated testing.
 */
export function createDeliveryRepository(model = Delivery) {
  return {
    async ensureIndexes() {
      await model.createIndexes();
    },

    async findLatest(matchId) {
      const doc = await model
        .findOne({ m: matchId })
        .sort({ s: -1 })
        .lean();
      return fromDeliveryDocument(doc);
    },

    async findLatestCompleted(matchId, through) {
      const doc = await model.findOne({ m: matchId, s: { $lte: through }, ic: true })
        .sort({ s: -1 }).lean();
      return fromDeliveryDocument(doc);
    },

    async findByCycle(matchId, cycle, startSeq, endSeq) {
      const filter = { m: matchId, c: cycle };
      if (Number.isSafeInteger(startSeq) && Number.isSafeInteger(endSeq)) {
        filter.s = { $gte: startSeq, $lte: endSeq };
      }
      const docs = await model
        .find(filter)
        .sort({ s: 1 })
        .lean();
      return docs.map(fromDeliveryDocument);
    },

    async findSince(matchId, since = 0) {
      const docs = await model
        .find({ m: matchId, s: { $gt: since } })
        .sort({ s: 1 })
        .lean();
      return docs.map(fromDeliveryDocument);
    },

    async findRange(matchId, after, through, limit = 256) {
      const docs = await model.find({ m: matchId, s: { $gt: after, $lte: through } })
        .sort({ s: 1 }).limit(limit).lean();
      return docs.map(fromDeliveryDocument);
    },

    async insert(delivery) {
      const payload = toDeliveryDocument(delivery);
      const created = await model.create(payload);
      return fromDeliveryDocument(created.toObject ? created.toObject() : created);
    },
  };
}
