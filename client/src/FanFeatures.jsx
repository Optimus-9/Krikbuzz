import { useEffect, useRef, useState } from 'react';
import './fanFeatures.css';

const SESSION_KEY = 'krikbuzz.session';
const MATCH = '/api/matches/demo';
const BUCKETS = ['0-5', '6-10', '11+'];

export async function apiJSON(path, { token, body, signal } = {}) {
  const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', signal, cache: 'no-store',
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Object.assign(new Error(result?.error || `Request failed (HTTP ${response.status})`), { status: response.status });
  return result;
}

function readToken() { try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; } }
function saveToken(token) {
  try { if (token) sessionStorage.setItem(SESSION_KEY, token); else sessionStorage.removeItem(SESSION_KEY); } catch { /* session still works in memory */ }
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
    apiJSON('/api/auth/me', { token, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setUser(result.user); setSessionError(''); }
    }).catch(err => {
      if (controller.signal.aborted) return;
      if (err.status === 401) { setUser(null); setToken(''); saveToken(''); setSessionError('Session expired. Sign in again.'); }
      else setSessionError('Could not verify session. Reconnect to try again.');
    }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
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
    try { await auth.authenticate(mode, { email, password, ...(mode === 'signup' ? { name } : {}) }); setPassword(''); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section className="panel fan-panel" aria-labelledby="fan-heading">
    <div className="panel-heading"><div><p className="eyebrow">Fan zone</p><h2 id="fan-heading">{auth.user ? `Hi, ${auth.user.name}` : 'Join the action'}</h2></div>{auth.user && <span className="fan-tag">{auth.user.role}</span>}</div>
    {auth.user ? <div className="fan-body"><p>You're signed in. Predict the next over and climb the leaderboard.</p><button className="fan-secondary" onClick={auth.logout}>Sign out</button></div> :
      <form className="fan-body fan-form" onSubmit={submit}>
        <div className="fan-tabs" aria-label="Account action">
          <button type="button" aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setError(''); }}>Sign in</button>
          <button type="button" aria-pressed={mode === 'signup'} onClick={() => { setMode('signup'); setError(''); }}>Create account</button>
        </div>
        {mode === 'signup' && <label>Name<input required maxLength={60} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></label>}
        <label>Email<input required type="email" maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Password<input required type="password" minLength={8} maxLength={72} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {(error || auth.sessionError) && <p className="fan-error" role="alert">{error || auth.sessionError}</p>}
        <button className="primary-button" disabled={busy || auth.checking}>{busy ? 'Please wait...' : auth.checking ? 'Checking session...' : mode === 'signup' ? 'Create account' : 'Sign in'}</button>
      </form>}
  </section>;
}

export function PredictionPanel({ auth, match, connection, subscribe }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const token = auth.user ? auth.token : '';
  const overStarted = match.overAttemptCount > 0;
  useEffect(() => subscribe(event => { if (event.type === 'leaderboard') setRefresh(n => n + 1); }), [subscribe]);
  useEffect(() => {
    if (!token) { setData(null); return; }
    if (connection !== 'connected') return;
    const controller = new AbortController();
    apiJSON(`${MATCH}/predictions`, { token, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [token, match.innings, match.currentOver, overStarted, connection, refresh]);
  useEffect(() => {
    if (!token || connection !== 'connected') return;
    const timer = setInterval(() => setRefresh(n => n + 1), 15000);
    return () => clearInterval(timer);
  }, [token, connection]);
  const target = data?.window;
  const previous = data?.predictions?.find(p => p.innings === target?.innings && p.over === target?.over);
  const validTarget = target?.over != null && target?.innings === match.innings &&
    (target.over > match.currentOver || (target.over === match.currentOver && !overStarted));
  const canSubmit = Boolean(token && validTarget && !previous && !busy && connection === 'connected');
  async function choose(bucket) {
    if (!canSubmit) return;
    setBusy(true); setError('');
    try {
      const result = await apiJSON(`${MATCH}/predictions`, { token, body: { innings: target.innings, over: target.over, bucket } });
      setData(old => old ? { ...old, predictions: [result.prediction, ...old.predictions.filter(p => p.innings !== result.prediction.innings || p.over !== result.prediction.over)] } : old);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); setRefresh(n => n + 1); }
  }
  return <section className="panel fan-panel" aria-labelledby="prediction-heading">
    <div className="panel-heading"><div><p className="eyebrow">Make your call</p><h2 id="prediction-heading">Predict the next over</h2></div><span className="fan-tag">10 pts</span></div>
    <div className="fan-body">
      <p>Exact bucket: 10 points. Adjacent bucket: 3. Predictions lock on the first delivery, including extras.</p>
      {!auth.user ? <p className="fan-hint">Sign in to make a prediction.</p> : !data ? <p className="fan-hint">Loading prediction window...</p> :
        <><div className="prediction-status"><strong>{target?.over == null ? 'Waiting for next innings' : `Over ${target.over}`}</strong><span>{previous ? 'Submitted' : validTarget ? 'Open' : 'Locked / refreshing'}</span></div>
        <div className="bucket-grid">{BUCKETS.map(bucket => <button key={bucket} type="button" disabled={!canSubmit} aria-pressed={previous?.bucket === bucket} onClick={() => choose(bucket)}>{bucket}<small>runs</small></button>)}</div>
        {data.predictions.length > 0 && <div className="prediction-history"><h3>Your recent picks</h3>{data.predictions.slice(0, 4).map(p => <div key={`${p.innings}-${p.over}`}><span>Innings #{p.innings} · Over {p.over} · {p.bucket}</span><strong>{p.status === 'settled' ? `+${p.points} pts` : p.status === 'void' ? 'Not played' : 'Pending'}</strong></div>)}</div>}</>}
      {error && <p className="fan-error" role="alert">{error}</p>}
    </div>
  </section>;
}

export function LeaderboardPanel({ connection, subscribe, user }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const revision = useRef(0);
  useEffect(() => subscribe(event => {
    if (event.type === 'leaderboard' && Array.isArray(event.leaderboard)) { revision.current++; setRows(event.leaderboard); setError(''); }
  }), [subscribe]);
  useEffect(() => {
    if (connection !== 'connected') return;
    let disposed = false, controller = null;
    async function load() {
      if (controller) return;
      const request = new AbortController(); controller = request;
      const version = revision.current;
      try { const result = await apiJSON(`${MATCH}/leaderboard`, { signal: request.signal }); if (!disposed && version === revision.current) { setRows(result.leaderboard); setError(''); } }
      catch (err) { if (!disposed) setError(err.message); }
      finally { if (controller === request) controller = null; }
    }
    load(); const timer = setInterval(load, 15000);
    return () => { disposed = true; clearInterval(timer); controller?.abort(); };
  }, [connection]);
  return <section className="panel fan-panel" aria-labelledby="leaderboard-heading">
    <div className="panel-heading"><div><p className="eyebrow">Fan rankings</p><h2 id="leaderboard-heading">Leaderboard</h2></div><span className="fan-tag">All matches</span></div>
    {error && <p className="fan-error fan-body" role="alert">{error}</p>}
    {!rows ? <p className="empty">Loading rankings...</p> : rows.length === 0 ? <p className="empty">No settled predictions yet. Be the first to score.</p> :
      <ol className="leaderboard-list">{rows.map((row, index) => <li key={row.userId} className={row.userId === user?.id ? 'own-rank' : ''}><span className="rank-number">{index + 1}</span><span><strong>{row.name}{row.userId === user?.id ? ' (you)' : ''}</strong><small>{row.correct} correct · {row.predictions} settled</small></span><strong className="rank-points">{row.points}<small>pts</small></strong></li>)}</ol>}
  </section>;
}
