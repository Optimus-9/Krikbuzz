import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplaySession } from '../src/services/replaySession.js';

const ball = seq => ({ seq });

test('register before replay: live arrivals during delayed query and send are ordered and deduplicated', async () => {
  const sent = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const session = createReplaySession({
    since: 2, pageSize: 1,
    readPage: async (after, through) => {
      await gate;
      return after < through ? [ball(after + 1)] : [];
    },
    sendReplay: async b => { sent.push(b.seq); if (b.seq === 3) session.acceptLive(ball(7)); },
    sendLive: b => sent.push(b.seq), close: reason => assert.fail(reason),
  });
  const replay = session.replay(5);
  session.acceptLive(ball(5));
  session.acceptLive(ball(6));
  release();
  await replay;
  session.acceptLive(ball(7));
  session.acceptLive(ball(8));
  assert.deepEqual(sent, [3, 4, 5, 6, 7, 8]);
  assert.equal(session.isLive(), true);
});

test('missing persisted sequence closes instead of silently skipping', async () => {
  const sent = [], reasons = [];
  const session = createReplaySession({ since: 0, readPage: async () => [ball(2)], sendReplay: b => sent.push(b.seq), sendLive: b => sent.push(b.seq), close: r => reasons.push(r) });
  await session.replay(2);
  assert.deepEqual(sent, []);
  assert.equal(reasons.length, 1);
  assert.equal(session.isLive(), false);
});

test('gap in live feed closes; duplicates are ignored', async () => {
  const sent = [], reasons = [];
  const session = createReplaySession({ since: 4, readPage: async () => [], sendReplay: b => sent.push(b.seq), sendLive: b => sent.push(b.seq), close: r => reasons.push(r) });
  await session.replay(4);
  session.acceptLive(ball(4)); session.acceptLive(ball(5)); session.acceptLive(ball(7)); session.acceptLive(ball(6));
  assert.deepEqual(sent, [5]);
  assert.equal(reasons.length, 1);
});

test('bounded pending buffer terminates slow replay', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let closed = 0;
  const session = createReplaySession({ since: 0, maxPending: 2, readPage: async () => { await gate; return [ball(1)]; }, sendReplay: () => assert.fail('closed'), sendLive: () => assert.fail('closed'), close: () => closed++ });
  const replay = session.replay(1);
  session.acceptLive(ball(2)); session.acceptLive(ball(3)); session.acceptLive(ball(4));
  release(); await replay;
  assert.equal(closed, 1);
});
