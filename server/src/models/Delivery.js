import mongoose from 'mongoose';

/**
 * Append-only delivery log schema using compact field keys to minimize Atlas storage.
 *
 * Key mapping:
 *  m  -> matchId          (permanent public identifier, e.g. "demo")
 *  s  -> seq              (globally increasing integer across innings, cycles, restarts)
 *  c  -> cycle            (increasing simulated match identifier)
 *  i  -> innings          (globally unique integer innings identity: 1, 2, 3, 4, ...)
 *  n  -> inningsNumber    (display innings: 1 or 2)
 *  cs -> cycleStartSeq    (first delivery seq of this cycle)
 *  o  -> over             (1-based over number)
 *  a  -> attemptInOver    (1-based delivery attempt in this over; 1 locks predictions)
 *  b  -> strikerId        (compact player ID)
 *  ns -> nonStrikerId     (compact player ID)
 *  oc -> outcome          ('0'|'1'|'2'|'3'|'4'|'6'|'W'|'WD'|'NB')
 *  r  -> runs             (total team runs from this delivery)
 *  br -> batterRuns       (runs credited to batter)
 *  er -> extraRuns        (extras from this delivery)
 *  lg -> isLegal          (boolean)
 *  wk -> isWicket         (boolean)
 *  fh -> freeHit          (boolean, whether this delivery was a free hit)
 *  tr -> teamRuns         (innings total runs after this delivery)
 *  tw -> teamWickets      (innings wickets after this delivery)
 *  lb -> legalBalls       (innings legal balls after this delivery)
 *  ov -> overCompleted    (boolean)
 *  ic -> inningsCompleted (boolean)
 *  mc -> matchCompleted   (boolean)
 *  tg -> target           (number | null)
 *  ts -> timestamp        (epoch milliseconds)
 */
const deliverySchema = new mongoose.Schema(
  {
    m: { type: String, required: true },
    s: { type: Number, required: true },
    c: { type: Number, required: true },
    i: { type: Number, required: true },
    n: { type: Number, required: true, enum: [1, 2] },
    cs: { type: Number, required: true },
    o: { type: Number, required: true },
    a: { type: Number, required: true },
    b: { type: String, required: true },
    ns: { type: String, required: true },
    oc: { type: String, required: true, enum: ['0', '1', '2', '3', '4', '6', 'W', 'WD', 'NB'] },
    r: { type: Number, required: true },
    br: { type: Number, required: true },
    er: { type: Number, required: true },
    lg: { type: Boolean, required: true },
    wk: { type: Boolean, required: true },
    fh: { type: Boolean, required: true },
    tr: { type: Number, required: true },
    tw: { type: Number, required: true },
    lb: { type: Number, required: true },
    ov: { type: Boolean, required: true },
    ic: { type: Boolean, required: true },
    mc: { type: Boolean, required: true },
    tg: { type: Number, default: null },
    ts: { type: Number, required: true },
  },
  {
    versionKey: false,
    timestamps: false,
  }
);

// Single unique compound index enforces unique seq per match AND serves
// head recovery, cycle reconstruction, and ascending `since` replay queries.
deliverySchema.index({ m: 1, s: 1 }, { unique: true });

export function toDeliveryDocument(delivery) {
  return {
    m: delivery.matchId,
    s: delivery.seq,
    c: delivery.cycle,
    i: delivery.innings,
    n: delivery.inningsNumber,
    cs: delivery.cycleStartSeq,
    o: delivery.over,
    a: delivery.attemptInOver,
    b: delivery.strikerId,
    ns: delivery.nonStrikerId,
    oc: delivery.outcome,
    r: delivery.runs,
    br: delivery.batterRuns,
    er: delivery.extraRuns,
    lg: delivery.isLegal,
    wk: delivery.isWicket,
    fh: delivery.freeHit,
    tr: delivery.teamRuns,
    tw: delivery.teamWickets,
    lb: delivery.legalBalls,
    ov: delivery.overCompleted,
    ic: delivery.inningsCompleted,
    mc: delivery.matchCompleted,
    tg: delivery.target ?? null,
    ts: delivery.timestamp,
  };
}

export function fromDeliveryDocument(doc) {
  if (!doc) return null;
  return {
    matchId: doc.m,
    seq: doc.s,
    cycle: doc.c,
    innings: doc.i,
    inningsNumber: doc.n,
    cycleStartSeq: doc.cs,
    over: doc.o,
    attemptInOver: doc.a,
    strikerId: doc.b,
    nonStrikerId: doc.ns,
    outcome: doc.oc,
    runs: doc.r,
    batterRuns: doc.br,
    extraRuns: doc.er,
    isLegal: doc.lg,
    isWicket: doc.wk,
    freeHit: doc.fh,
    teamRuns: doc.tr,
    teamWickets: doc.tw,
    legalBalls: doc.lb,
    overCompleted: doc.ov,
    inningsCompleted: doc.ic,
    matchCompleted: doc.mc,
    target: doc.tg ?? null,
    timestamp: doc.ts,
  };
}

export const Delivery = mongoose.models.Delivery || mongoose.model('Delivery', deliverySchema);
