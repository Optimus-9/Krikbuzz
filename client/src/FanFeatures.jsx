import { useEffect, useRef, useState } from 'react';
import './fanFeatures.css';
import { takePredictionReward } from './stadiumEffects.mjs';

const SESSION_KEY = 'krikbuzz.session';
const MATCH = '/api/matches/demo';
const BUCKETS = [
  { id: '0-5', label: '0-5', hint: 'Low scoring' },
  { id: '6-10', label: '6-10', hint: 'Balanced over' },
  { id: '11+', label: '11+', hint: 'Big over' },
];

export async function apiJSON(path, { token, body, signal } = {}) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    signal,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw Object.assign(new Error(result?.error || `Request failed (HTTP ${response.status})`), {
      status: response.status,
    });
  }
  return result;
}

function readToken() {
  try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; }
}
function saveToken(token) {
  try {
    if (token) sessionStorage.setItem(SESSION_KEY, token);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* session still works in memory */ }
}

export function useFanAuth(connection) {
  const [token, setToken] = useState(readToken);
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(token));
  const [sessionError, setSessionError] = useState('');
  useEffect(() => {
    if (!token) { setChecking(false); return; }
    const controller = new AbortController();
    setChecking(true);
    apiJSON('/api/auth/me', { token, signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) { setUser(result.user); setSessionError(''); }
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        if (err.status === 401) {
          setUser(null); setToken(''); saveToken(''); setSessionError('Session expired. Sign in again.');
        } else {
          setSessionError('Could not verify session. Reconnect to try again.');
        }
      })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [token, connection]);
  async function authenticate(mode, body) {
    const result = await apiJSON(`/api/auth/${mode}`, { body });
    saveToken(result.token); setToken(result.token); setUser(result.user); setSessionError('');
  }
  function logout() { saveToken(''); setToken(''); setUser(null); setSessionError(''); }
  return { token, user, checking, sessionError, authenticate, logout };
}

export function AuthPanel({ auth }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await auth.authenticate(mode, { email, password, ...(mode === 'signup' ? { name } : {}) });
      setPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel fan-panel" aria-labelledby="fan-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Fan zone</p>
          <h2 id="fan-heading">{auth.user ? `Hi, ${auth.user.name}` : 'Join the action'}</h2>
        </div>
        {auth.user && <span className="fan-tag">{auth.user.role}</span>}
      </div>
      {auth.user ? (
        <div className="fan-body signed-in-card">
          <div className="signed-in-row">
            <span className="signed-in-avatar" aria-hidden="true">
              {auth.user.name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{auth.user.name}</strong>
              <p>Signed in. Predict the next over and climb the leaderboard.</p>
            </div>
          </div>
          <button type="button" className="fan-secondary" onClick={auth.logout}>Sign out</button>
        </div>
      ) : (
        <form className="fan-body fan-form" onSubmit={submit}>
          <div className="fan-tabs" aria-label="Account action">
            <button type="button" aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setError(''); }}>
              Sign in
            </button>
            <button type="button" aria-pressed={mode === 'signup'} onClick={() => { setMode('signup'); setError(''); }}>
              Create account
            </button>
          </div>
          {mode === 'signup' && (
            <label>
              Name
              <input required maxLength={60} autoComplete="name" placeholder="Your fan name" value={name} onChange={e => setName(e.target.value)} />
            </label>
          )}
          <label>
            Email
            <input required type="email" maxLength={254} autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              minLength={8}
              maxLength={72}
              placeholder="Minimum 8 characters"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>
          <div className="feedback-slot" aria-live="polite">{(error || auth.sessionError) && <p className="fan-error" role="alert">{error || auth.sessionError}</p>}</div>
          <button type="submit" className="primary-button" disabled={busy || auth.checking}>
            {busy ? 'Please wait...' : auth.checking ? 'Checking session...' : mode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
        </form>
      )}
    </section>
  );
}

export function PredictionPanel({ auth, match, connection, subscribe, onReward }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const token = auth.user ? auth.token : '';
  const overStarted = match.overAttemptCount > 0;
  const [rewardPulse, setRewardPulse] = useState(0);
  const pendingBefore = useRef(new Map());
  const eligibleOver = useRef(new Map());
  useEffect(() => subscribe(event => {
    if (event.type === 'stadium_reset') { eligibleOver.current.clear(); return; }
    if (event.type !== 'stadium_ball') return;
    const b = event.ball;
    if (!b.overCompleted && !b.inningsCompleted) return;
    const key = `${b.innings}:${b.over}`;
    const now = performance.now();
    for (const [k, at] of eligibleOver.current) if (now - at > 15000) eligibleOver.current.delete(k);
    if (pendingBefore.current.get(key) === 'pending') eligibleOver.current.set(key, now);
  }), [subscribe]);
  useEffect(() => {
    if (!token || connection !== 'connected') { pendingBefore.current.clear(); eligibleOver.current.clear(); return; }
    const rows = data?.predictions || [];
    if (takePredictionReward(pendingBefore.current, rows, eligibleOver.current, performance.now())) {
      setRewardPulse(n => n + 1); onReward?.();
    }
    pendingBefore.current = new Map(rows.map(p => [`${p.innings}:${p.over}`, p.status]));
  }, [data, token, connection, onReward]);
  useEffect(() => subscribe(event => { if (event.type === 'leaderboard') setRefresh(n => n + 1); }), [subscribe]);
  useEffect(() => {
    if (!token) { setData(null); return; }
    if (connection !== 'connected') return;
    const controller = new AbortController();
    apiJSON(`${MATCH}/predictions`, { token, signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [token, match.innings, match.currentOver, overStarted, connection, refresh]);
  useEffect(() => {
    if (!token || connection !== 'connected') return;
    const timer = setInterval(() => setRefresh(n => n + 1), 15000);
    return () => clearInterval(timer);
  }, [token, connection]);
  const target = data?.window;
  const previous = data?.predictions?.find(p => p.innings === target?.innings && p.over === target?.over);
  const validTarget =
    target?.over != null &&
    target?.innings === match.innings &&
    (target.over > match.currentOver || (target.over === match.currentOver && !overStarted));
  const canSubmit = Boolean(token && validTarget && !previous && !busy && connection === 'connected');
  const windowState = previous ? 'submitted' : validTarget ? 'open' : 'locked';
  const windowLabel = previous ? 'Submitted' : validTarget ? 'Open' : 'Locked';

  const totalEarned = data?.predictions
    ? data.predictions.reduce((sum, p) => sum + (p.status === 'settled' ? (p.points || 0) : 0), 0)
    : 0;

  async function choose(bucket) {
    if (!canSubmit) return;
    setBusy(true); setError('');
    try {
      const result = await apiJSON(`${MATCH}/predictions`, {
        token,
        body: { innings: target.innings, over: target.over, bucket },
      });
      setData(old =>
        old
          ? {
              ...old,
              predictions: [
                result.prediction,
                ...old.predictions.filter(p => p.innings !== result.prediction.innings || p.over !== result.prediction.over),
              ],
            }
          : old
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false); setRefresh(n => n + 1);
    }
  }

  return (
    <section className="panel fan-panel prediction-panel" aria-labelledby="prediction-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Prediction arena</p>
          <h2 id="prediction-heading">Predict the next over</h2>
        </div>
        <span className="fan-tag is-accent">10 pts</span>
      </div>
      <div className="fan-body">
        <p className="arena-rules">
          Exact bucket: <strong>10 pts</strong> · Adjacent: <strong>3 pts</strong>. Locks on the first delivery (including extras).
        </p>

        {!auth.user ? (
          <p className="fan-hint">Sign in to make a prediction and earn points.</p>
        ) : !data ? (
          <p className="fan-hint">Loading prediction window...</p>
        ) : (
          <>
            <div className="prediction-window-bar">
              <div>
                <span className="window-eyebrow">Target</span>
                <strong>{target?.over == null ? 'Waiting for next innings' : `Over ${target.over}`}</strong>
              </div>
              <span className={`pred-state-pill is-${windowState}`}>{windowLabel}</span>
            </div>

            <div className="bucket-grid">
              {BUCKETS.map(bucket => {
                const selected = previous?.bucket === bucket.id;
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    className={`bucket-card ${selected ? 'is-selected' : ''}`}
                    disabled={!canSubmit}
                    aria-pressed={selected}
                    onClick={() => choose(bucket.id)}
                  >
                    <span className="bucket-value">{bucket.label}</span>
                    <small>runs</small>
                    <span className="bucket-sub">{selected ? 'Your pick' : bucket.hint}</span>
                  </button>
                );
              })}
            </div>

              <div className="prediction-history">
                <div className="history-header">
                  <h3>Your recent picks</h3>
                  <span key={rewardPulse} className={`earned-total ${rewardPulse ? 'reward-flash' : ''}`}>{totalEarned} pts recent</span>
                </div>
                <div className="prediction-history-viewport" tabIndex={0} role="region" aria-label="Recent predictions, scroll for more">
                {data.predictions.length === 0 && <p className="ai-muted">No recent picks yet.</p>}
                {data.predictions.slice(0, 5).map(p => {
                  const statusClass =
                    p.status === 'settled' ? 'is-settled' : p.status === 'void' ? 'is-void' : 'is-pending';
                  const statusText =
                    p.status === 'settled' ? `+${p.points} pts` : p.status === 'void' ? 'Void' : 'Pending';
                  return (
                    <div key={`${p.innings}-${p.over}`} className="history-row">
                      <span>
                        Innings #{p.innings} · Over {p.over} · <strong>{p.bucket}</strong>
                      </span>
                      <span className={`pred-status-chip ${statusClass}`}>{statusText}</span>
                    </div>
                  );
                })}
                </div>
              </div>
          </>
        )}
        <div className="feedback-slot" aria-live="polite">{error && <p className="fan-error" role="alert">{error}</p>}</div>
      </div>
    </section>
  );
}

export function LeaderboardPanel({ connection, subscribe, user }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const revision = useRef(0);
  useEffect(() => subscribe(event => {
    if (event.type === 'leaderboard' && Array.isArray(event.leaderboard)) {
      revision.current++; setRows(event.leaderboard); setError('');
    }
  }), [subscribe]);
  useEffect(() => {
    if (connection !== 'connected') return;
    let disposed = false, controller = null;
    async function load() {
      if (controller) return;
      const request = new AbortController(); controller = request;
      const version = revision.current;
      try {
        const result = await apiJSON(`${MATCH}/leaderboard`, { signal: request.signal });
        if (!disposed && version === revision.current) { setRows(result.leaderboard); setError(''); }
      } catch (err) {
        if (!disposed) setError(err.message);
      } finally {
        if (controller === request) controller = null;
      }
    }
    load();
    const timer = setInterval(load, 15000);
    return () => { disposed = true; clearInterval(timer); controller?.abort(); };
  }, [connection]);

  return (
    <section className="panel fan-panel" aria-labelledby="leaderboard-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Fan rankings</p>
          <h2 id="leaderboard-heading">Leaderboard</h2>
        </div>
        <span className="fan-tag">All matches</span>
      </div>
      <div className="leaderboard-viewport" tabIndex={0} role="region" aria-label="Fan rankings, scroll for more">
      {error && <p className="fan-error fan-body" role="alert">{error}</p>}
      {!rows ? (
        <p className="empty">Loading rankings...</p>
      ) : rows.length === 0 ? (
        <p className="empty">No settled predictions yet. Be the first to score.</p>
      ) : (
        <ol className="leaderboard-list">
          {rows.map((row, index) => {
            const rankClass = index === 0 ? 'rank-1' : index === 1 ? 'rank-2' : index === 2 ? 'rank-3' : '';
            const isOwn = row.userId === user?.id;
            return (
              <li key={row.userId} className={`${rankClass} ${isOwn ? 'own-rank' : ''}`}>
                <span className="rank-badge">{index + 1}</span>
                <span className="rank-info">
                  <strong>
                    {row.name}
                    {isOwn && <em className="you-pill">you</em>}
                  </strong>
                  <small>
                    {row.correct} correct · {row.predictions} settled
                  </small>
                </span>
                <strong className="rank-points">
                  {row.points}
                  <small>pts</small>
                </strong>
              </li>
            );
          })}
        </ol>
      )}
      </div>
    </section>
  );
}
