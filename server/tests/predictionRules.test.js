import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUCKETS, bucketForRuns, pointsForBucket, predictionWindow, canPredict, getOverResult } from '../src/services/predictionRules.js';
const state = { cycle: 1, cycleStartSeq: 1, innings: 1, currentOver: 3, overAttemptCount: 0, oversPerInnings: 10 };

test('all bucket boundaries and exact/adjacent/far scoring', () => {
  for (const [runs, bucket] of [[0,'0-5'],[5,'0-5'],[6,'6-10'],[10,'6-10'],[11,'11+'],[35,'11+']]) assert.equal(bucketForRuns(runs), bucket);
  for (const [i, a] of BUCKETS.entries()) for (const [j, b] of BUCKETS.entries()) assert.equal(pointsForBucket(a, b), i === j ? 10 : Math.abs(i-j) === 1 ? 3 : 0);
});
test('first delivery attempt locks current over even before database acknowledgement', () => {
  const before = predictionWindow(state);
  assert.equal(before.over, 3);
  assert.ok(canPredict(before, { innings: 1, over: 3 }));
  const during = predictionWindow(state, 3);
  assert.equal(during.over, 4);
  assert.equal(canPredict(during, { innings: 1, over: 3 }), false);
  assert.ok(canPredict(during, { innings: 1, over: 4 }));
  const afterWide = predictionWindow({ ...state, overAttemptCount: 1 });
  assert.equal(afterWide.over, 4);
  assert.equal(canPredict(afterWide, { innings: 1, over: 3 }), false);
});
test('rejects previous innings, completed and distant overs, and closes after over ten starts', () => {
  const w = predictionWindow({ ...state, innings: 3, currentOver: 10, overAttemptCount: 1 });
  assert.equal(w.over, null);
  for (const [innings, over] of [[1,10],[3,10],[3,11],[3,9],[3,0]]) assert.equal(canPredict(w,{innings,over}),false);
  assert.equal(canPredict(predictionWindow(state), { innings: 1, over: 5 }), false);
});
test('settlement counts extras and only finishes at over or innings completion', () => {
  const rows = [ { innings: 1, over: 3, runs: 4 }, { innings: 1, over: 3, runs: 1, isLegal: false } ];
  assert.equal(getOverResult(rows, 1, 3, { innings: 1 }), null);
  rows.push({ innings: 1, over: 3, runs: 6, inningsCompleted: true });
  assert.deepEqual(getOverResult(rows, 1, 3, { innings: 2 }), { status: 'settled', runs: 11, bucket: '11+' });
  assert.deepEqual(getOverResult(rows, 1, 4, { innings: 2 }), { status: 'void' });
  assert.equal(getOverResult(rows, 2, 1, { innings: 2 }), null);
});
