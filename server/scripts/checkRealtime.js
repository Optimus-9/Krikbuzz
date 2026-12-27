// Run against an already running local or deployed Krikbuzz server.
// Measures real native WebSocket delivery, not an in-memory mock.
import { WebSocket } from 'ws';
import { once } from 'node:events';
const base = new URL(process.argv[2] || 'http://localhost:5000');
const isLocal = ['localhost','127.0.0.1','[::1]'].includes(base.hostname);
const wsBase = new URL('/ws', base); wsBase.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sockets = [];
let problem = null;
async function until(predicate, timeout = 45000) {
  const end = Date.now() + timeout;
  while (!predicate()) {
    if (problem) throw problem;
    if (Date.now() > end) throw new Error('Timed out waiting for deliveries');
    await sleep(25);
  }
  if (problem) throw problem;
}
async function getHead() {
  const res = await fetch(new URL('/api/matches', base), { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Matches HTTP ${res.status}`);
  const match = (await res.json()).matches.find(m => m.id === 'demo');
  if (!match || !Number.isSafeInteger(match.lastSeq)) throw new Error('No valid demo head');
  return match.lastSeq;
}
async function connect(since) {
  const url = new URL(wsBase); url.searchParams.set('matchId', 'demo'); url.searchParams.set('since', String(since));
  const ws = new WebSocket(url, { handshakeTimeout: 30000 });
  const fan = { ws, lastSeq: since, received: new Map(), intentionalClose: false };
  sockets.push(fan);
  ws.on('message', raw => {
    try {
      const b = JSON.parse(raw);
      if (b.type !== 'ball') return;
      if (b.seq !== fan.lastSeq + 1) throw new Error(`Gap or duplicate: expected ${fan.lastSeq + 1}, got ${b.seq}`);
      fan.lastSeq = b.seq;
      fan.received.set(b.seq, { arrived: Date.now(), monotonicArrival: performance.now(), timestamp: b.timestamp });
    } catch (err) { problem ??= err; }
  });
  ws.on('error', err => { if (!fan.intentionalClose) problem ??= err; });
  ws.on('close', () => { if (!fan.intentionalClose) problem ??= new Error('Unexpected socket disconnect'); });
  await once(ws, 'open');
  return fan;
}
try {
  const since = await getHead();
  const fans = await Promise.all(Array.from({length:50}, () => connect(since)));
  const start = Math.max(since, ...fans.map(f => f.lastSeq));
  const end = start + 8;
  await until(() => fans.every(f => f.lastSeq >= end));
  let maxSkew = 0, maxLatency = -Infinity, minLatency = Infinity, maxInterval = 0;
  for (let seq = start + 1; seq <= end; seq++) {
    const rows = fans.map(f => f.received.get(seq));
    if (rows.some(r => !r)) throw new Error(`Missing ball ${seq}`);
    const arrivals = rows.map(r => r.monotonicArrival);
    maxSkew = Math.max(maxSkew, Math.max(...arrivals) - Math.min(...arrivals));
    for (const r of rows) {
      if (!Number.isFinite(r.timestamp)) throw new Error('Missing timestamp');
      maxLatency = Math.max(maxLatency, r.arrived - r.timestamp);
      minLatency = Math.min(minLatency, r.arrived - r.timestamp);
    }
    if (seq > start+1) maxInterval = Math.max(maxInterval, rows[0].timestamp - fans[0].received.get(seq-1).timestamp);
  }
  console.log(`50 clients x 8 balls = 400 ordered deliveries; no gaps or duplicates.`);
  console.log(`Max fan-out arrival spread: ${Math.ceil(maxSkew)} ms`);
  const latencyVerified = isLocal && minLatency >= 0;
  if (latencyVerified) console.log(`Max generation-to-receipt latency: ${maxLatency} ms (local clock)`);
  else {
    console.log(`Raw cross-clock timestamp differences: ${minLatency} to ${maxLatency} ms`);
    console.warn('Absolute one-way latency UNVERIFIED: server/client clock offset is unknown or timestamps went backwards.');
  }
  console.log(`Max observed generation interval: ${maxInterval} ms`);
  const first = fans[0]; first.intentionalClose = true;
  const previous = first.lastSeq;
  const close = once(first.ws, 'close'); first.ws.close(); await close;
  await until(() => fans[1].lastSeq >= previous + 3);
  const boundary = fans[1].lastSeq;
  const rejoined = await connect(previous);
  await until(() => rejoined.lastSeq >= boundary + 1);
  console.log(`Reconnect PASS: ${previous} -> ${rejoined.lastSeq}, replay and live contiguous.`);
  if (maxSkew >= 1000 || (latencyVerified && maxLatency >= 1000) || maxInterval > 3000) {
    console.warn('Timing target missed in this sample (check clock sync for latency).'); process.exitCode = 1;
  } else if (latencyVerified) console.log('Timing targets passed for this sample.');
  else console.log('Fan-out spread and generation interval targets passed; absolute latency not verified.');
} catch (err) { console.error(err.message); process.exitCode = 1; }
finally { for (const fan of sockets) { fan.intentionalClose = true; fan.ws.terminate(); } }
