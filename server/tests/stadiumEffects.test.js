import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresentationGate, celebrationFor, takePredictionReward, playCue } from '../../client/src/stadiumEffects.mjs';

test('presentation gate ignores bootstrap, replay fence, burst and long gap; resumes normal cadence', () => {
  const gate = createPresentationGate();
  assert.equal(gate.accept(5, 100), false);
  gate.arm(9);
  assert.equal(gate.accept(6, 2900), false);
  assert.equal(gate.accept(9, 5700), false);
  assert.equal(gate.accept(10, 5710), false);
  assert.equal(gate.accept(11, 8510), true);
  assert.equal(gate.accept(12, 20000), false);
  assert.equal(gate.accept(13, 22800, false), false);
  gate.reset(); gate.arm(20);
  assert.equal(gate.accept(21, 26000), false);
  assert.equal(gate.accept(22, 28800), true);
});
test('celebration uses committed batter runs and actual wickets, including innings finish', () => {
  assert.equal(celebrationFor({seq:1, runs:4, batterRuns:0}), null);
  assert.equal(celebrationFor({seq:2, batterRuns:4}).type, 'four');
  assert.equal(celebrationFor({seq:3, batterRuns:6}).type, 'six');
  assert.equal(celebrationFor({seq:4, isWicket:true, inningsCompleted:true}).type, 'wicket');
  assert.equal(celebrationFor({seq:5, inningsCompleted:true}).type, 'innings');
});
test('reward requires a pending prediction, live completion, positive points and consumes eligibility', () => {
  const previous = new Map([['1:3','pending']]);
  const eligible = new Map([['1:3',1000]]);
  const row = { innings:1, over:3, status:'settled', points:3 };
  assert.equal(takePredictionReward(previous,[row],eligible,2000),true);
  assert.equal(takePredictionReward(previous,[row],eligible,2000),false);
  assert.equal(takePredictionReward(new Map(),[row],new Map([['1:3',1000]]),2000),false);
  assert.equal(takePredictionReward(previous,[row],new Map([['1:3',1000]]),17000),false);
  assert.equal(takePredictionReward(previous,[{...row,points:0}],new Map([['1:3',1000]]),2000),false);
});
test('cue schedules bounded original tones and stays silent when context is suspended', () => {
  const stops = [];
  const param = {setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
  const ctx = {state:'running', currentTime:10, createOscillator:()=>({frequency:param,connect(){},disconnect(){},start(){},stop:t=>stops.push(t)}),createGain:()=>({gain:param,connect(){},disconnect(){}})};
  assert.equal(playCue(ctx,{},'six'),true);
  assert.equal(stops.length,4); assert.ok(stops.every(t=>t>10&&t<11));
  ctx.state='suspended'; assert.equal(playCue(ctx,{},'wicket'),false);
  assert.equal(stops.length,4);
});
