import { BUCKETS, canPredict, getOverResult, pointsForBucket, predictionWindow } from './predictionRules.js';

export function createPredictionService({ Prediction, simulator, repository, broadcast, logger = console }) {
  const matchId = 'demo';
  let running = null, requested = false, stopped = false, timer, unsubscribe, unsubscribeResync;
  const window = () => predictionWindow(simulator.getState(), simulator.getStartingOver());
  function requireReady() {
    if (!simulator.isReady()) throw Object.assign(new Error('Match is recovering. Try again.'), { status: 503 });
  }
  async function submit(user, input) {
    requireReady();
    if (!Number.isSafeInteger(input?.innings) || !Number.isSafeInteger(input?.over) || !BUCKETS.includes(input?.bucket)) {
      throw Object.assign(new Error('Provide integer innings, 1-based over and bucket 0-5, 6-10 or 11+.'), { status: 400 });
    }
    // Synchronous validation and reservation before the first await. The single
    // simulator sets startingOver synchronously before generating/persisting a ball.
    // A prediction admitted here is valid even if its database write completes later.
    const w = window();
    if (!canPredict(w, input)) throw Object.assign(new Error('That over is locked or is not the next available over.'), { status: 409 });
    let prediction;
    try {
      prediction = await Prediction.create({ matchId, cycle: w.cycle, cycleStartSeq: w.cycleStartSeq,
        innings: input.innings, over: input.over, bucket: input.bucket, userId: user.id, name: user.name });
    } catch (err) {
      if (err.code === 11000) throw Object.assign(new Error('You already predicted this over.'), { status: 409 });
      throw err;
    }
    // Reconcile even when an over finished while this insert was in flight.
    requestReconcile();
    return { prediction: publicPrediction(prediction) };
  }
  function publicPrediction(p) {
    return { innings: p.innings, over: p.over, bucket: p.bucket, status: p.status,
      points: p.points, actualRuns: p.actualRuns, actualBucket: p.actualBucket };
  }
  async function own(user) {
    requireReady();
    const rows = await Prediction.find({ matchId, userId: user.id }).sort({ innings: -1, over: -1 }).limit(20).lean();
    return { window: window(), predictions: rows.map(publicPrediction) };
  }
  async function leaderboard() {
    return Prediction.aggregate([
      { $match: { matchId, status: 'settled' } },
      { $group: { _id: '$userId', name: { $first: '$name' }, points: { $sum: '$points' },
        correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } }, predictions: { $sum: 1 } } },
      { $sort: { points: -1, correct: -1, name: 1, _id: 1 } }, { $limit: 100 },
      { $project: { _id: 0, userId: '$_id', name: 1, points: 1, correct: 1, predictions: 1 } },
    ]);
  }
  async function cycleRows(group, through) {
    const rows = [];
    let after = group.cycleStartSeq - 1;
    while (after < through) {
      const page = await repository.findRange(matchId, after, through, 256);
      if (!page.length) break;
      for (const ball of page) {
        if (ball.cycle !== group.cycle) return rows;
        rows.push(ball);
        if (ball.matchCompleted) return rows;
      }
      after = page.at(-1).seq;
    }
    return rows;
  }
  async function reconcile() {
    if (!simulator.isReady()) return;
    const head = simulator.getState();
    const groups = await Prediction.aggregate([
      { $match: { matchId, status: 'pending' } },
      { $group: { _id: { cycle: '$cycle', cycleStartSeq: '$cycleStartSeq', innings: '$innings', over: '$over' } } },
      { $sort: { '_id.cycle': 1, '_id.innings': 1, '_id.over': 1 } },
    ]);
    const cache = new Map();
    let changed = false;
    for (const { _id: group } of groups) {
      if (!cache.has(group.cycle)) cache.set(group.cycle, await cycleRows(group, head.lastSeq));
      const result = getOverResult(cache.get(group.cycle), group.innings, group.over, head);
      if (!result) continue;
      const filter = { matchId, innings: group.innings, over: group.over, status: 'pending' };
      if (result.status === 'void') {
        const r = await Prediction.updateMany(filter, { $set: { status: 'void', points: 0 } });
        changed ||= r.modifiedCount > 0;
      } else for (const bucket of BUCKETS) {
        const r = await Prediction.updateMany({ ...filter, bucket }, { $set: { status: 'settled',
          actualRuns: result.runs, actualBucket: result.bucket, points: pointsForBucket(bucket, result.bucket) } });
        changed ||= r.modifiedCount > 0;
      }
    }
    if (changed) broadcast(matchId, { type: 'leaderboard', leaderboard: await leaderboard() });
  }
  function requestReconcile() {
    if (stopped) return;
    requested = true;
    if (running) return;
    running = (async () => {
      while (requested && !stopped) {
        requested = false;
        try { await reconcile(); } catch (err) { logger.error?.('[predictions] Settlement failed; will retry:', err.message); }
      }
    })().finally(() => { running = null; if (requested && !stopped) requestReconcile(); });
  }
  function start() {
    unsubscribe = simulator.onDelivery(ball => { if (ball.overCompleted || ball.inningsCompleted) requestReconcile(); });
    unsubscribeResync = simulator.onResync(requestReconcile);
    timer = setInterval(requestReconcile, 15000); timer.unref();
    requestReconcile();
  }
  async function stop() { stopped = true; clearInterval(timer); unsubscribe?.(); unsubscribeResync?.(); await running; }
  return { submit, own, leaderboard, window, start, stop };
}
