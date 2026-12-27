const KEY = 'krikbuzz.public-score.v1';
const MAX_AGE = 45 * 86400000;
export function encodeSnapshot(view, now = Date.now()) {
  // Store only public cricket facts. No credentials, account, chat or predictions.
  const data = { version: 1, savedAt: now, view: { match: view.match, balls: view.balls.slice(-80), lastSeq: view.lastSeq, latestBall: view.latestBall, recovered: 0 } };
  return JSON.stringify(data);
}
export function decodeSnapshot(raw, now = Date.now()) {
  try {
    const data = JSON.parse(raw);
    const v = data?.view, m = v?.match;
    if (data?.version !== 1 || !Number.isFinite(data.savedAt) || data.savedAt > now + 60000 || now - data.savedAt > MAX_AGE ||
        m?.id !== 'demo' || !Number.isSafeInteger(v.lastSeq) || v.lastSeq < 0 || v.lastSeq !== m.lastSeq ||
        !m.scoreboard || !Array.isArray(m.batters) || !Array.isArray(m.teams) || !Array.isArray(m.overTotals) || !Array.isArray(v.balls) || v.balls.length > 80 ||
        v.balls.some(b => b.matchId !== 'demo' || !Number.isSafeInteger(b.seq) || b.seq > v.lastSeq || !b.score || !b.striker)) return null;
    return { ...v, recovered: 0, cachedAt: data.savedAt };
  } catch { return null; }
}
export function readOfflineScore() { try { return decodeSnapshot(localStorage.getItem(KEY)); } catch { return null; } }
export function writeOfflineScore(view) { try { if (view) localStorage.setItem(KEY, encodeSnapshot(view)); } catch { /* private mode / storage quota */ } }
