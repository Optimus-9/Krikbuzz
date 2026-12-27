import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createWebSocketHub } from '../src/services/webSocketHub.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!predicate()) { if (Date.now() > end) throw new Error('Timed out'); await sleep(10); }
}

test('50 native WebSockets receive each ball, then ordered replay survives concurrent delivery', { timeout: 15000 }, async () => {
  const server = createServer();
  const history = [], listeners = new Set(), resync = new Set();
  const simulator = {
    isReady: () => true,
    getState: () => ({ lastSeq: history.length }),
    onDelivery: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    onResync: fn => { resync.add(fn); return () => resync.delete(fn); },
  };
  let gate = null, replayReadStarted = false;
  const hub = createWebSocketHub({ server, simulator, readPage: async (_matchId, after, through, limit) => {
    if (gate) { replayReadStarted = true; await gate; }
    return history.filter(b => b.seq > after && b.seq <= through).slice(0, limit);
  }, logger: {} });
  const clients = [];
  const emit = () => {
    const ball = { matchId: 'demo', seq: history.length + 1, timestamp: Date.now() };
    history.push(ball);
    for (const fn of listeners) fn(ball);
  };
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=`;
    async function connect(since) {
      const ws = new WebSocket(base + since), received = [];
      clients.push(ws);
      ws.on('message', raw => received.push({ ...JSON.parse(raw), receivedAt: Date.now() }));
      await once(ws, 'open');
      ws.on('error', () => {});
      return { ws, received };
    }
    const fans = await Promise.all(Array.from({ length: 50 }, () => connect(0)));
    for (let i = 0; i < 5; i++) emit();
    await until(() => fans.every(f => f.received.length === 5));
    for (const fan of fans) {
      assert.deepEqual(fan.received.map(b => b.seq), [1,2,3,4,5]);
      assert.ok(fan.received.every(b => b.type === 'ball' && b.receivedAt - b.timestamp < 1000));
    }
    const disconnected = fans[0];
    const closed = once(disconnected.ws, 'close'); disconnected.ws.close(); await closed;
    emit(); emit(); emit();
    let release;
    gate = new Promise(resolve => { release = resolve; });
    const reconnecting = await connect(5);
    await until(() => replayReadStarted);
    emit(); emit(); // these must wait until 6,7,8 are replayed
    release(); gate = null;
    await until(() => reconnecting.received.length === 5);
    emit(); await until(() => reconnecting.received.length === 6);
    assert.deepEqual(reconnecting.received.map(b => b.seq), [6,7,8,9,10,11]);
    for (const fan of fans.slice(1)) {
      await until(() => fan.received.length === 11);
      assert.deepEqual(fan.received.map(b => b.seq), Array.from({length:11}, (_,i)=>i+1));
    }
    // Ambiguous database commit: force reconnection rather than skip a ball.
    const reclosed = once(reconnecting.ws, 'close');
    for (const fn of resync) fn();
    await reclosed;
  } finally {
    for (const ws of clients) ws.terminate();
    await hub.close();
    await new Promise(resolve => server.close(resolve));
  }
});
