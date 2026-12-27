import { WebSocket, WebSocketServer } from 'ws';
import { createReplaySession } from './replaySession.js';

const MAX_BUFFER_BYTES = 1024 * 1024;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_CLIENTS = 100;

function rejectUpgrade(socket, status, message) {
  socket.end(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

// One hub on the same HTTP server as Express, no extra listening port.
export function createWebSocketHub({ server, simulator, readPage, decorateBall = ball => ball, matchId = 'demo', logger = console }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES, perMessageDeflate: false });
  const sessions = new Map();
  let closed = false;

  function encodeBall(ball) {
    // Decorating uses the in-memory commentary cache only. If it fails,
    // the authoritative ball still reaches all clients unchanged.
    let decorated = ball;
    try { decorated = decorateBall(ball) || ball; } catch { /* score first */ }
    return JSON.stringify({ ...decorated, type: 'ball' });
  }

  function send(ws, payload, callback) {
    if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > MAX_BUFFER_BYTES) {
      throw new Error('Socket closed or backpressured');
    }
    ws.send(payload, callback);
  }

  function onUpgrade(req, socket, head) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { return rejectUpgrade(socket, 400, 'Bad Request'); }
    if (url.pathname !== '/ws') return rejectUpgrade(socket, 404, 'Not Found');
    if (url.searchParams.getAll('matchId').length !== 1 || url.searchParams.get('matchId') !== matchId) {
      return rejectUpgrade(socket, 404, 'Not Found');
    }
    const raw = url.searchParams.get('since') ?? '0';
    const since = Number(raw);
    if (url.searchParams.getAll('since').length > 1 || !/^\d+$/.test(raw) || !Number.isSafeInteger(since)) {
      return rejectUpgrade(socket, 400, 'Bad Request');
    }
    if (closed || !simulator.isReady() || sessions.size >= MAX_CLIENTS) return rejectUpgrade(socket, 503, 'Service Unavailable');
    if (since > simulator.getState().lastSeq) return rejectUpgrade(socket, 400, 'Bad Request');
    wss.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => ws.terminate());
      const entry = { alive: true, session: null };
      const session = createReplaySession({
        since,
        readPage: (after, through, limit) => readPage(matchId, after, through, limit),
        sendReplay: ball => new Promise((resolve, reject) => {
          send(ws, encodeBall(ball), err => err ? reject(err) : resolve());
        }),
        sendLive: (ball, encoded) => send(ws, encoded ?? encodeBall(ball), err => { if (err) ws.terminate(); }),
        close: () => ws.terminate(),
      });
      entry.session = session;
      sessions.set(ws, entry);
      ws.on('pong', () => { entry.alive = true; });
      ws.on('close', () => { session.dispose(); sessions.delete(ws); });
      // Subscribe/register FIRST, take the high-water mark SECOND, then query.
      // Both operations are synchronous: a committed delivery cannot slip between them.
      void session.replay(simulator.getState().lastSeq);
    });
  }

  server.on('upgrade', onUpgrade);
  const unsubscribe = simulator.onDelivery(ball => {
    if (ball.matchId !== matchId) return;
    const encoded = encodeBall(ball); // serialize once for all live fans
    for (const { session } of sessions.values()) session.acceptLive(ball, encoded);
  });
  // A write may have committed even when MongoDB returned an error. Reconnect
  // all fans to the durable log rather than silently skipping an unknown ball.
  const unsubscribeResync = simulator.onResync(() => {
    for (const [ws, { session }] of sessions) { session.dispose(); ws.terminate(); }
  });
  const heartbeat = setInterval(() => {
    for (const [ws, entry] of sessions) {
      if (!entry.alive) { ws.terminate(); continue; }
      entry.alive = false;
      try { ws.ping(); } catch { ws.terminate(); }
    }
  }, 30000);
  heartbeat.unref();

  // Extension point for chat, commentary and leaderboard updates. Ball replay
  // stays separate. Non-ball events are not durable/replayed by this method.
  function broadcast(targetMatch, event) {
    if (targetMatch !== matchId || !event?.type || event.type === 'ball') return;
    const payload = JSON.stringify(event);
    for (const [ws, { session }] of sessions) {
      if (!session.isLive()) continue;
      try { send(ws, payload, err => { if (err) ws.terminate(); }); }
      catch { ws.terminate(); }
    }
  }

  async function close() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    unsubscribeResync();
    server.off('upgrade', onUpgrade);
    for (const [ws, { session }] of sessions) { session.dispose(); ws.terminate(); }
    sessions.clear();
    await new Promise(resolve => wss.close(() => resolve()));
    logger.log?.('[ws] Hub closed.');
  }

  return { broadcast, close, clientCount: () => sessions.size };
}
