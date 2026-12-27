// Presentation only. The authoritative score/replay path does not depend on this.
export function createPresentationGate() {
  let fence = null;
  let previousArrival = null;
  return {
    reset() { fence = null; previousArrival = null; },
    arm(head) { if (Number.isSafeInteger(head) && head >= 0) fence = head; },
    accept(seq, arrival, visible = true) {
      const elapsed = previousArrival === null ? null : arrival - previousArrival;
      previousArrival = arrival;
      // A burst or long interruption is deliberately silent, even after the fence.
      return visible && fence !== null && seq > fence && elapsed !== null && elapsed >= 1200 && elapsed <= 6500;
    },
  };
}

export function celebrationFor(ball) {
  if (!ball) return null;
  const name = ball.striker?.name || 'Batter';
  const type = ball.isWicket ? 'wicket' : ball.batterRuns === 6 ? 'six' : ball.batterRuns === 4 ? 'four' : ball.inningsCompleted ? 'innings' : null;
  if (!type) return null;
  const [label, detail] = {
    wicket: ['WICKET!', `${name} departs`], six: ['SIX!', `${name} scores six`],
    four: ['FOUR!', `${name} scores four`], innings: ['INNINGS COMPLETE', 'Final delivery recorded'],
  }[type];
  return { type, label, detail, seq: ball.seq };
}

// Original synthesized cues. No media downloads, samples or external services.
const CUES = {
  four: [[523,.0,.12],[659,.12,.13],[784,.25,.22]],
  six: [[523,0,.1],[659,.1,.1],[784,.2,.1],[1047,.3,.27]],
  wicket: [[392,0,.16],[294,.16,.16],[196,.32,.25]],
  prediction: [[659,0,.12],[880,.12,.12],[1047,.24,.24]],
  innings: [[392,0,.15],[523,.15,.15],[659,.3,.15],[523,.45,.27]],
};
export function playCue(context, output, type) {
  if (context.state !== 'running' || !CUES[type]) return false;
  const now = context.currentTime + .015;
  for (const [frequency, offset, duration] of CUES[type]) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const start = now + offset;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(.16, start + .02);
    gain.gain.exponentialRampToValueAtTime(.001, start + duration);
    osc.connect(gain); gain.connect(output);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    osc.start(start); osc.stop(start + duration + .01);
  }
  return true;
}

// Only reward a prediction known to be pending before an eligible live over ended.
export function takePredictionReward(previous, rows, eligible, now) {
  let reward = false;
  for (const row of rows) {
    const key = `${row.innings}:${row.over}`;
    const end = eligible.get(key);
    if (row.status !== 'pending') eligible.delete(key);
    if (previous.get(key) === 'pending' && row.status === 'settled' && row.points > 0 && end !== undefined && now - end <= 15000) reward = true;
  }
  return reward;
}
