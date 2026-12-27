import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatchSimulator } from '../src/services/matchSimulator.js';
import { predictionWindow, canPredict } from '../src/services/predictionRules.js';

test('the actual simulator locks a first attempt before its write and after a wide', async () => {
  let release;
  const simulator = createMatchSimulator({ repository: {
    findLatest: async () => null,
    insert: ball => new Promise(resolve => { release = () => resolve(ball); }),
  } });
  await simulator.recover();
  assert.equal(predictionWindow(simulator.getState(), simulator.getStartingOver()).over, 1);
  const delivery = simulator.step('WD');
  assert.equal(simulator.getStartingOver(), 1);
  assert.equal(canPredict(predictionWindow(simulator.getState(), simulator.getStartingOver()), { innings: 1, over: 1 }), false);
  release(); await delivery;
  assert.equal(simulator.getStartingOver(), null);
  assert.equal(simulator.getState().scoreboard.legalBalls, 0);
  assert.equal(predictionWindow(simulator.getState()).over, 2);
});
