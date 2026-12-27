import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLiveBall, createLiveView, ballLabel, describeBall, FEED_LIMIT } from '../../client/src/liveMatchState.mjs';

const a = { id: 'a', name: 'A' }, b = { id: 'b', name: 'B' };
const team1 = { id: 'EMR', name: 'Emerald', shortName: 'EMR' };
const team2 = { id: 'LIM', name: 'Lime', shortName: 'LIM' };
const batter = player => ({ ...player, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
const snapshot = { id: 'demo', lastSeq: 0, cycle: 1, innings: 1, inningsNumber: 1,
  teams: [team1, team2], battingTeam: team1, bowlingTeam: team2, overTotals: [],
  scoreboard: { runs: 0, wickets: 0, extras: 0, legalBalls: 0, overs: '0.0', runRate: 0, target: null },
  batters: [batter(a), batter(b)] };
const delivery = (seq, overrides = {}) => ({ matchId: 'demo', seq, cycle: 1, cycleStartSeq: 1,
  innings: 1, inningsNumber: 1, over: 1, attemptInOver: seq,
  outcome: '4', runs: 4, batterRuns: 4, extraRuns: 0, isLegal: true, isWicket: false,
  striker: a, nonStriker: b, score: { runs: seq * 4, wickets: 0, legalBalls: seq, overs: '0.1', runRate: 24, target: null },
  ...overrides });

test('snapshot is the authoritative baseline, newer REST rows are not pre-applied', () => {
  const view = createLiveView({ ...snapshot, lastSeq: 2 }, [delivery(3), delivery(2), delivery(1)]);
  assert.deepEqual(view.balls.map(x => x.seq), [1, 2]);
  assert.equal(view.lastSeq, 2);
});
test('applies authoritative score and batter statistics without mutating baseline', () => {
  const view = createLiveView(snapshot, []);
  const next = applyLiveBall(view, delivery(1));
  assert.equal(next.match.scoreboard.runs, 4);
  assert.equal(next.match.batters[0].runs, 4);
  assert.equal(next.match.batters[0].fours, 1);
  assert.equal(view.match.batters[0].runs, 0);
  assert.equal(next.lastSeq, 1);
});
test('deduplicates repeats and refuses a sequence gap before state advances', () => {
  const view = applyLiveBall(createLiveView(snapshot, []), delivery(1));
  assert.equal(applyLiveBall(view, delivery(1)), view);
  assert.throws(() => applyLiveBall(view, delivery(3)), /sequence gap/);
  assert.equal(view.lastSeq, 1);
});
test('wide counts as an extra and not a ball faced', () => {
  const view = applyLiveBall(createLiveView(snapshot, []), delivery(1, {
    outcome: 'WD', runs: 1, batterRuns: 0, extraRuns: 1, isLegal: false,
    score: { ...snapshot.scoreboard, runs: 1 },
  }));
  assert.equal(view.match.scoreboard.extras, 1);
  assert.equal(view.match.batters[0].balls, 0);
  assert.equal(ballLabel(view.latestBall), 'Wd');
  assert.equal(describeBall(view.latestBall), 'Wide. 1 extra run.');
});
test('new innings resets batting totals and changes batting team, preserving sequence', () => {
  const first = applyLiveBall(createLiveView(snapshot, []), delivery(1, { inningsCompleted: true }));
  const second = applyLiveBall(first, delivery(2, { innings: 2, inningsNumber: 2, attemptInOver: 1,
    score: { runs: 4, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 24, target: 5 } }));
  assert.equal(second.match.battingTeam.id, 'LIM');
  assert.equal(second.match.batters[0].runs, 4);
  assert.equal(second.match.scoreboard.runs, 4);
  assert.equal(second.lastSeq, 2);
  const nextCycle = applyLiveBall(second, delivery(3, { cycle: 2, cycleStartSeq: 3, innings: 3, inningsNumber: 1 }));
  assert.equal(nextCycle.match.battingTeam.id, 'LIM');
  assert.equal(nextCycle.match.batters[0].runs, 4);
  assert.equal(nextCycle.lastSeq, 3);
});
test('recent feed bounded without truncating applied sequence or cumulative score', () => {
  let view = createLiveView(snapshot, []);
  for (let seq = 1; seq <= FEED_LIMIT + 10; seq++) view = applyLiveBall(view, delivery(seq));
  assert.equal(view.lastSeq, FEED_LIMIT + 10);
  assert.equal(view.balls.length, FEED_LIMIT);
  assert.equal(view.balls[0].seq, 11);
  assert.equal(view.match.batters[0].runs, (FEED_LIMIT + 10) * 4);
});
