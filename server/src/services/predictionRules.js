export const BUCKETS = ['0-5', '6-10', '11+'];
export function bucketForRuns(runs) {
  return runs <= 5 ? BUCKETS[0] : runs <= 10 ? BUCKETS[1] : BUCKETS[2];
}
export function pointsForBucket(predicted, actual) {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
// All over numbers are 1-based; innings IDs never repeat between cycles.
export function predictionWindow(state, startingOver = null) {
  const current = state.currentOver;
  const started = state.overAttemptCount > 0 || startingOver === current;
  const open = started ? current + 1 : current;
  return { cycle: state.cycle, cycleStartSeq: state.cycleStartSeq, innings: state.innings,
    over: open <= state.oversPerInnings ? open : null, currentOver: current, started, maxOver: state.oversPerInnings };
}
export function canPredict(window, input) {
  if (input.innings !== window.innings || !Number.isInteger(input.over) || input.over < 1 || input.over > window.maxOver) return false;
  // While an over is underway predict the following one. At the boundary,
  // the not-yet-started current over and the following over are both future.
  return input.over === window.currentOver + 1 || (!window.started && input.over === window.currentOver);
}
export function getOverResult(deliveries, innings, over, head) {
  const rows = deliveries.filter(b => b.innings === innings && b.over === over);
  const finished = rows.some(b => b.overCompleted || b.inningsCompleted);
  if (finished) {
    const runs = rows.reduce((sum, b) => sum + b.runs, 0);
    return { status: 'settled', runs, bucket: bucketForRuns(runs) };
  }
  if (head.innings > innings && rows.length === 0) return { status: 'void' };
  return null;
}
