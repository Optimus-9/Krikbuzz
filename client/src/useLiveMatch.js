import { useCallback, useEffect, useRef, useState } from 'react';
import { applyLiveBall, createLiveView } from './liveMatchState.mjs';
import { readOfflineScore, writeOfflineScore } from './offlineScore.mjs';
import { createPresentationGate } from './stadiumEffects.mjs';

const MATCH_ID = 'demo';

async function getJSON(path, signal) {
  const response = await fetch(path, { signal, cache: 'no-store', headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Request failed (HTTP ${response.status})`);
  return response.json();
}

export function useLiveMatch() {
  const listeners = useRef(new Set());
  const subscribe = useCallback(listener => { listeners.current.add(listener); return () => listeners.current.delete(listener); }, []);
  const [view, setView] = useState(readOfflineScore);
  const [connection, setConnection] = useState(() => navigator.onLine ? 'loading' : 'offline');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [liveBall, setLiveBall] = useState(null);

  useEffect(() => {
    let disposed = false;
    let current = null;
    let socket = null;
    let retryTimer = null;
    let watchdog = null;
    let controller = null;
    let failures = 0;
    let reconnectHead = null;
    let lastActivity = 0;
    let lastSaved = 0;
    let presentationRequest = null;
    const presentation = createPresentationGate();
    function notify(event) {
      for (const listener of listeners.current) {
        try { listener(event); } catch (err) { console.warn('Live event listener failed', err); }
      }
    }
    function resetPresentation() {
      presentationRequest?.abort(); presentationRequest = null;
      presentation.reset(); setLiveBall(null); notify({ type: 'stadium_reset' });
    }
    function armPresentation(ws) {
      resetPresentation();
      if (document.visibilityState !== 'visible') return;
      const request = new AbortController(); presentationRequest = request;
      const timeout = setTimeout(() => request.abort(), 10000);
      // The REST head is captured after the socket opens. Anything at/below it
      // is historical for presentation purposes, regardless of replay speed.
      void getJSON('/api/matches', request.signal).then(({ matches }) => {
        if (disposed || socket !== ws || request.signal.aborted || presentationRequest !== request) return;
        const head = matches.find(m => m.id === MATCH_ID)?.lastSeq;
        if (Number.isSafeInteger(head)) presentation.arm(Math.max(head, current.lastSeq));
      }).catch(() => { /* fail silent; never block scores */ }).finally(() => {
        clearTimeout(timeout);
        if (presentationRequest === request) presentationRequest = null;
      });
    }
    function onVisibility() {
      if (disposed) return;
      if (socket?.readyState === WebSocket.OPEN) armPresentation(socket);
      else resetPresentation();
    }
    function save(force = false) {
      if (current && (force || Date.now() - lastSaved >= 8000)) {
        writeOfflineScore(current); lastSaved = Date.now();
      }
    }
    const onPageHide = () => save(true);
    // A restored snapshot is display-only until the authoritative REST bootstrap succeeds.
    resetPresentation();
    setView(readOfflineScore());
    setError('');
    setConnection(navigator.onLine ? 'loading' : 'offline');

    function scheduleRetry(message) {
      if (disposed || retryTimer !== null) return;
      clearInterval(watchdog);
      watchdog = null;
      setConnection(navigator.onLine ? 'reconnecting' : 'offline');
      setError(message);
      if (!navigator.onLine) return;
      const delay = Math.min(1000 * 2 ** Math.min(failures++, 4), 15000);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (current) connect(); else bootstrap();
      }, delay);
    }

    function disconnect(message) {
      const old = socket;
      socket = null;
      resetPresentation();
      if (current) reconnectHead = current.lastSeq;
      if (old) {
        old.onopen = old.onmessage = old.onerror = old.onclose = null;
        old.close();
      }
      scheduleRetry(message);
    }

    function connect() {
      if (disposed || socket || !current) return;
      if (!navigator.onLine) { setConnection('offline'); return; }
      setConnection('connecting');
      const url = new URL('/ws', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('matchId', MATCH_ID);
      url.searchParams.set('since', String(current.lastSeq));
      const ws = new WebSocket(url);
      socket = ws;
      lastActivity = Date.now();
      ws.onopen = () => {
        if (disposed || socket !== ws) return;
        lastActivity = Date.now();
        // OPEN confirms transport, not the end of replay.
        setConnection('connected');
        setError('');
        armPresentation(ws);
      };
      ws.onmessage = event => {
        if (disposed || socket !== ws) return;
        try {
          const ball = JSON.parse(event.data);
          if (ball.type !== 'ball') {
            for (const listener of listeners.current) {
              try { listener(ball); } catch (err) { console.warn('Live event listener failed', err); }
            }
            return;
          }
          const next = applyLiveBall(current, ball);
          if (next === current) return;
          lastActivity = Date.now();
          failures = 0;
          // Count deliveries applied after reconnect, not just visible feed rows.
          if (reconnectHead !== null) next.recovered = next.lastSeq - reconnectHead;
          current = next;
          setView(next);
          save();
          if (presentation.accept(ball.seq, performance.now(), document.visibilityState === 'visible')) {
            setLiveBall(ball); notify({ type: 'stadium_ball', ball });
          }
        } catch {
          disconnect('Sequence mismatch. Recovering from the last applied ball.');
        }
      };
      ws.onerror = () => {
        if (!disposed && socket === ws) disconnect('WebSocket unavailable. Reconnecting.');
      };
      ws.onclose = () => {
        if (disposed || socket !== ws) return;
        disconnect('Connection interrupted. Your score is preserved while we reconnect.');
      };
      // A socket can remain open after a network outage. The demo should produce a ball every 3s.
      watchdog = setInterval(() => {
        if (Date.now() - lastActivity > 20000) disconnect('No new deliveries. Reconnecting.');
      }, 2000);
    }

    async function bootstrap() {
      if (disposed || controller || current) return;
      if (!navigator.onLine) { setConnection('offline'); return; }
      setConnection('loading');
      const request = new AbortController();
      controller = request;
      const timeout = setTimeout(() => request.abort(), 60000);
      try {
        const health = await getJSON('/api/health', request.signal);
        if (health.status !== 'ok') throw new Error('Backend is not ready');
        const { matches } = await getJSON('/api/matches', request.signal);
        const match = matches.find(item => item.id === MATCH_ID);
        if (!match) throw new Error('Demo match not available');
        // Only fetch recent history at first load. Everything after the snapshot is replayed by WS.
        const since = Math.max(0, match.lastSeq - 40);
        const { balls } = await getJSON(`/api/matches/${MATCH_ID}/balls?since=${since}`, request.signal);
        if (disposed) return;
        current = createLiveView(match, balls);
        setView(current);
        save(true);
        setError('');
        connect();
      } catch (err) {
        if (!disposed) scheduleRetry(!navigator.onLine ? 'Network offline. Your last score is preserved.' : err.name === 'AbortError' ? 'Server is taking longer than expected.' : err.message);
      } finally {
        clearTimeout(timeout);
        if (controller === request) controller = null;
      }
    }

    function onOffline() {
      if (disposed) return;
      clearTimeout(retryTimer);
      retryTimer = null;
      setConnection('offline');
      resetPresentation();
      save(true);
      controller?.abort();
      if (socket) disconnect('Network offline. Your last score is preserved.');
    }
    function onOnline() {
      if (disposed) return;
      clearTimeout(retryTimer);
      retryTimer = null;
      if (current) connect(); else bootstrap();
    }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    bootstrap();
    return () => {
      save(true);
      disposed = true;
      presentationRequest?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(retryTimer);
      clearInterval(watchdog);
      controller?.abort();
      socket?.close();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [attempt]);

  return { view, connection, error, subscribe, liveBall, retry: () => setAttempt(value => value + 1) };
}
