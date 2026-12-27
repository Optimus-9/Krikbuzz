import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyDelivery,
  calculateRunRate,
  createInitialMatchState,
  formatOvers,
  reconstructCycleState,
} from '../src/engine/cricketEngine.js';

function playSequence(initialState, outcomes) {
  let state = initialState;
  const deliveries = [];
  for (let i = 0; i < outcomes.length; i += 1) {
    const result = applyDelivery(state, outcomes[i], 1700000000000 + i * 1000);
    state = result.nextState;
    deliveries.push(result.delivery);
  }
  return { state, deliveries };
}

describe('cricketEngine (pure reducer)', () => {
  it('handles ordinary runs and boundaries without mutating input state', () => {
    const initial = createInitialMatchState();
    const snapshot = structuredClone(initial);

    const { nextState, delivery } = applyDelivery(initial, '4', 1000);
    assert.deepEqual(initial, snapshot);

    assert.equal(delivery.seq, 1);
    assert.equal(delivery.outcome, '4');
    assert.equal(delivery.runs, 4);
    assert.equal(delivery.batterRuns, 4);
    assert.equal(delivery.extraRuns, 0);
    assert.equal(delivery.isLegal, true);
    assert.equal(delivery.attemptInOver, 1);

    assert.equal(nextState.runs, 4);
    assert.equal(nextState.legalBalls, 1);
    assert.equal(nextState.batterStats[initial.strikerId].runs, 4);
    assert.equal(nextState.batterStats[initial.strikerId].fours, 1);
    assert.equal(nextState.batterStats[initial.strikerId].balls, 1);

    const sixStep = applyDelivery(nextState, '6', 2000);
    assert.equal(sixStep.nextState.runs, 10);
    assert.equal(sixStep.nextState.batterStats[initial.strikerId].sixes, 1);
    assert.equal(sixStep.nextState.batterStats[initial.strikerId].runs, 10);
  });

  it('tracks wickets, legal balls, and brings in the next batter', () => {
    const initial = createInitialMatchState();
    const { nextState, delivery } = applyDelivery(initial, 'W', 1000);

    assert.equal(delivery.isWicket, true);
    assert.equal(delivery.isLegal, true);
    assert.equal(nextState.wickets, 1);
    assert.equal(nextState.legalBalls, 1);
    assert.equal(nextState.batterStats[initial.strikerId].out, true);
    assert.equal(nextState.batterStats[initial.strikerId].balls, 1);
    assert.notEqual(nextState.strikerId, initial.strikerId);
    assert.equal(nextState.nonStrikerId, initial.nonStrikerId);
    assert.equal(nextState.strikerId, 't1_p3');
  });

  it('handles wides by adding extra runs without advancing legal balls', () => {
    const initial = createInitialMatchState();
    const { nextState, delivery } = applyDelivery(initial, 'WD', 1000);

    assert.equal(delivery.outcome, 'WD');
    assert.equal(delivery.isLegal, false);
    assert.equal(delivery.runs, 1);
    assert.equal(delivery.extraRuns, 1);
    assert.equal(delivery.batterRuns, 0);
    assert.equal(delivery.attemptInOver, 1);

    assert.equal(nextState.runs, 1);
    assert.equal(nextState.extras, 1);
    assert.equal(nextState.legalBalls, 0);
    assert.equal(nextState.overAttemptCount, 1);
    assert.equal(nextState.batterStats[initial.strikerId].balls, 0);
    assert.equal(nextState.strikerId, initial.strikerId);
  });

  it('supports no-ball scoring and free-hit behavior', () => {
    const initial = createInitialMatchState();
    const nb = applyDelivery(initial, { outcome: 'NB', batterRuns: 1 }, 1000);

    assert.equal(nb.delivery.isLegal, false);
    assert.equal(nb.delivery.runs, 2);
    assert.equal(nb.delivery.extraRuns, 1);
    assert.equal(nb.delivery.batterRuns, 1);
    assert.equal(nb.nextState.freeHit, true);
    assert.equal(nb.nextState.legalBalls, 0);
    assert.equal(nb.nextState.strikerId, initial.nonStrikerId);

    // Wide during free hit preserves free hit.
    const wide = applyDelivery(nb.nextState, 'WD', 2000);
    assert.equal(wide.nextState.freeHit, true);

    // Wicket on free hit does not dismiss batter and clears free hit.
    const freeHitBall = applyDelivery(wide.nextState, 'W', 3000);
    assert.equal(freeHitBall.delivery.freeHit, true);
    assert.equal(freeHitBall.delivery.isWicket, false);
    assert.equal(freeHitBall.nextState.wickets, 0);
    assert.equal(freeHitBall.nextState.freeHit, false);
  });

  it('rotates strike on odd runs and at over completion', () => {
    const initial = createInitialMatchState();

    const oneRun = applyDelivery(initial, '1', 1000);
    assert.equal(oneRun.nextState.strikerId, initial.nonStrikerId);
    assert.equal(oneRun.nextState.nonStrikerId, initial.strikerId);

    // Play 4 dots then a single on the 6th legal ball: double swap keeps striker on strike.
    const { state } = playSequence(oneRun.nextState, ['0', '0', '0', '0', '1']);
    assert.equal(state.legalBalls, 6);
    assert.equal(state.strikerId, oneRun.nextState.strikerId);
    assert.equal(state.overAttemptCount, 0);
  });

  it('formats overs notation and computes run rate including zero legal balls', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(59), '9.5');
    assert.equal(formatOvers(60), '10.0');

    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(5, 0), 0);
    assert.equal(calculateRunRate(12, 6), 12);
    assert.equal(calculateRunRate(10, 4), 15);
  });

  it('completes an over after exactly six legal balls even with wides', () => {
    const initial = createInitialMatchState();
    const { state, deliveries } = playSequence(initial, ['WD', '1', '0', '2', '0', '0', '4']);

    assert.equal(deliveries[0].attemptInOver, 1);
    assert.equal(deliveries[0].overCompleted, false);
    assert.equal(deliveries[6].over, 1);
    assert.equal(deliveries[6].attemptInOver, 7);
    assert.equal(deliveries[6].overCompleted, true);
    assert.equal(state.legalBalls, 6);
    assert.equal(state.overTotals.length, 1);
    assert.equal(state.overTotals[0].runs, 8);
    assert.equal(state.overTotals[0].legalBalls, 6);
    assert.equal(state.overTotals[0].completed, true);
  });

  it('ends innings on 10 wickets (all out) and starts innings 2', () => {
    const initial = createInitialMatchState();
    const { state, deliveries } = playSequence(initial, ['4', ...Array(10).fill('W')]);

    const last = deliveries[deliveries.length - 1];
    assert.equal(last.inningsCompleted, true);
    assert.equal(last.matchCompleted, false);
    assert.equal(last.teamRuns, 4);
    assert.equal(last.teamWickets, 10);

    assert.equal(state.cycle, 1);
    assert.equal(state.innings, 2);
    assert.equal(state.inningsNumber, 2);
    assert.equal(state.target, 5);
    assert.equal(state.runs, 0);
    assert.equal(state.wickets, 0);
    assert.equal(state.legalBalls, 0);
    assert.equal(state.battingTeamId, 'LIME');
  });

  it('ends innings on 10 overs (60 legal balls)', () => {
    const initial = createInitialMatchState();
    const { state, deliveries } = playSequence(initial, Array(60).fill('1'));

    const last = deliveries[deliveries.length - 1];
    assert.equal(last.inningsCompleted, true);
    assert.equal(last.legalBalls, 60);
    assert.equal(last.teamRuns, 60);
    assert.equal(state.innings, 2);
    assert.equal(state.inningsNumber, 2);
    assert.equal(state.target, 61);
  });

  it('handles successful chase and transitions to next cycle without resetting seq', () => {
    const initial = createInitialMatchState();
    // Innings 1: 10 wickets for 4 runs (11 balls, target = 5).
    const first = playSequence(initial, ['4', ...Array(10).fill('W')]);
    // Innings 2: a single 6 wins on a partial over.
    const second = playSequence(first.state, ['6']);

    const winDelivery = second.deliveries[0];
    assert.equal(winDelivery.seq, 12);
    assert.equal(winDelivery.cycle, 1);
    assert.equal(winDelivery.innings, 2);
    assert.equal(winDelivery.inningsNumber, 2);
    assert.equal(winDelivery.over, 1);
    assert.equal(winDelivery.overCompleted, false);
    assert.equal(winDelivery.inningsCompleted, true);
    assert.equal(winDelivery.matchCompleted, true);
    assert.equal(winDelivery.teamRuns, 6);

    const nextCycle = second.state;
    assert.equal(nextCycle.cycle, 2);
    assert.equal(nextCycle.innings, 3);
    assert.equal(nextCycle.inningsNumber, 1);
    assert.equal(nextCycle.lastSeq, 12);
    assert.equal(nextCycle.cycleStartSeq, 13);
    assert.equal(nextCycle.lastResult.resultType, 'win');
    assert.equal(nextCycle.lastResult.winnerTeamId, 'LIME');
  });

  it('handles match tie cleanly', () => {
    const initial = createInitialMatchState();
    const first = playSequence(initial, ['4', ...Array(10).fill('W')]);
    const second = playSequence(first.state, ['4', ...Array(10).fill('W')]);

    assert.equal(second.deliveries[second.deliveries.length - 1].matchCompleted, true);
    assert.equal(second.state.cycle, 2);
    assert.equal(second.state.innings, 3);
    assert.equal(second.state.lastResult.resultType, 'tie');
    assert.equal(second.state.lastResult.winnerTeamId, null);
    assert.equal(second.state.lastResult.summary, 'Match tied');
  });

  it('reconstructs active and completed cycle states accurately from delivery facts', () => {
    const initial = createInitialMatchState();
    const partial = playSequence(initial, ['4', 'WD', '1', 'W', '6', '0', '2']);
    const rebuilt = reconstructCycleState(partial.deliveries);

    assert.equal(rebuilt.cycle, partial.state.cycle);
    assert.equal(rebuilt.innings, partial.state.innings);
    assert.equal(rebuilt.lastSeq, partial.state.lastSeq);
    assert.equal(rebuilt.runs, partial.state.runs);
    assert.equal(rebuilt.wickets, partial.state.wickets);
    assert.equal(rebuilt.extras, partial.state.extras);
    assert.equal(rebuilt.legalBalls, partial.state.legalBalls);
    assert.equal(rebuilt.strikerId, partial.state.strikerId);
    assert.equal(rebuilt.nonStrikerId, partial.state.nonStrikerId);
    assert.deepEqual(rebuilt.overTotals, partial.state.overTotals);
    assert.deepEqual(rebuilt.batterStats, partial.state.batterStats);

    // Reconstruct from a completed cycle -> advances to cycle 2 without resetting seq.
    const completed = playSequence(initial, ['4', ...Array(10).fill('W'), '6']);
    const rebuiltNext = reconstructCycleState(completed.deliveries);
    assert.equal(rebuiltNext.cycle, 2);
    assert.equal(rebuiltNext.innings, 3);
    assert.equal(rebuiltNext.lastSeq, 12);
    assert.equal(rebuiltNext.cycleStartSeq, 13);
  });
});
