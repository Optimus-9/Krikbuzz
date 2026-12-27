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
    async findLatest(matchId) {
      const doc = await model
        .findOne({ m: matchId })
        .sort({ s: -1 })
        .lean();
      return fromDeliveryDocument(doc);
    },

    async findByCycle(matchId, cycle) {
      const docs = await model
        .find({ m: matchId, c: cycle })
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

    async insert(delivery) {
      const payload = toDeliveryDocument(delivery);
      const created = await model.create(payload);
      return fromDeliveryDocument(created.toObject ? created.toObject() : created);
    },
  };
}
