import { useEffect, useRef, useState } from 'react';
import { apiJSON } from './FanFeatures.jsx';
import './bonusFeatures.css';

const MATCH = '/api/matches/demo';

export function InningsSummaryPanel({ view, connection, subscribe }) {
  const [summary, setSummary] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const version = useRef(0);
  const innings = view?.match.innings;
  const ended = Boolean(view?.latestBall?.inningsCompleted);
  function accept(value) {
    if (!value) return;
    setSummary(old =>
      !old || value.asOfSeq > old.asOfSeq || (value.asOfSeq === old.asOfSeq && (old.source === 'facts' || value.source !== 'facts'))
        ? value
        : old
    );
  }
  useEffect(() => subscribe(event => {
    if (event.type === 'innings_summary' && event.summary) accept(event.summary);
  }), [subscribe]);
  useEffect(() => {
    if (connection !== 'connected') return;
    const request = new AbortController();
    const id = ++version.current;
    apiJSON(`${MATCH}/summary`, { signal: request.signal })
      .then(result => {
        if (request.signal.aborted || id !== version.current) return;
        accept(result.summary); setLoaded(true); setError('');
      })
      .catch(err => { if (!request.signal.aborted) { setLoaded(true); setError(err.message); } });
    return () => request.abort();
  }, [connection, innings, ended]);
  async function generate() {
    if (!summary || busy || connection !== 'connected') return;
    setBusy(true); setError('');
    try { accept((await apiJSON(`${MATCH}/summary`, { body: { innings: summary.innings } })).summary); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return (
    <section className="panel bonus-panel summary-panel" aria-labelledby="summary-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Innings review</p>
          <h2 id="summary-heading">Three key highlights</h2>
        </div>
        <span className="ai-feature-tag">
          {summary && summary.source !== 'facts' ? '✦ AI curated' : 'Verified facts'}
        </span>
      </div>
      <div className="bonus-body summary-viewport" tabIndex={0} role="region" aria-label="Innings review, scroll for more">
        {!summary ? (
          <p className="ai-muted">
            {!loaded ? 'The latest innings review will appear here.' : 'Waiting for the first completed innings.'}
          </p>
        ) : (
          <>
            <div className="summary-score">
              <div className="summary-score-left">
                <span>{summary.team}</span>
                <small>Match {summary.cycle} / Innings {summary.inningsNumber} · #{summary.asOfSeq}</small>
              </div>
              <div className="summary-score-right">
                <strong>{summary.score.runs}/{summary.score.wickets}</strong>
                <small>{summary.score.overs} overs</small>
              </div>
            </div>
            <p className="summary-lead">{summary.summary}</p>
            <ol className="summary-highlights">
              {summary.highlights.slice(0, 3).map((text, i) => (
                <li key={`${summary.asOfSeq}-${i}`}>
                  <span className="highlight-num" aria-hidden="true">0{i + 1}</span>
                  <p>{text}</p>
                </li>
              ))}
            </ol>
            {summary.source === 'facts' ? (
              <>
                <button
                  type="button"
                  className="primary-button"
                  onClick={generate}
                  disabled={busy || connection !== 'connected'}
                >
                  {busy ? 'Curating highlights…' : 'Generate AI innings review ✦'}
                </button>
                <p className="ai-muted">
                  AI chooses three highlights from verified facts on demand, then saves the result for everyone.
                </p>
              </>
            ) : (
              <p className="ai-muted">
                AI-curated using {summary.model} · Saved for this completed innings.
              </p>
            )}
          </>
        )}
        {error && <p className="fan-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}

export function InstallPanel() {
  const [prompt, setPrompt] = useState(null);
  const [installed, setInstalled] = useState(
    () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  );
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    function onPrompt(e) { e.preventDefault(); setPrompt(e); }
    function onInstalled() { setInstalled(true); setPrompt(null); }
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(() => { if (alive) setReady(true); });
    return () => {
      alive = false;
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  async function install() {
    if (!prompt) return;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch { /* browser menu remains available */ }
    finally { setPrompt(null); }
  }
  return (
    <section className="panel bonus-panel" aria-labelledby="install-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Take the match with you</p>
          <h2 id="install-heading">Offline scorecard</h2>
        </div>
        <span className={`fan-tag ${ready ? 'is-accent' : ''}`}>{ready ? 'App ready' : 'Preparing'}</span>
      </div>
      <div className="bonus-body">
        <p>Open your last saved scoreboard and batting scorecard even without internet. Live interactions require a connection.</p>
        {installed ? (
          <p className="ai-muted">Krikbuzz is installed on this device.</p>
        ) : prompt ? (
          <button type="button" className="primary-button" onClick={install}>Install Krikbuzz</button>
        ) : (
          <p className="ai-muted">Use your browser's Install app or Add to Home Screen option when available.</p>
        )}
      </div>
    </section>
  );
}

function asBytes(key) {
  return Uint8Array.from(
    atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (key.length % 4)) % 4)),
    ch => ch.charCodeAt(0)
  );
}

export function WicketAlertsPanel({ auth, connection }) {
  const supported =
    window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [config, setConfig] = useState(null);
  const [registration, setRegistration] = useState(null);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!supported) return;
    let disposed = false;
    navigator.serviceWorker.ready
      .then(async reg => {
        const sub = await reg.pushManager.getSubscription();
        if (!disposed) { setRegistration(reg); setSubscribed(Boolean(sub)); }
      })
      .catch(() => {});
    return () => { disposed = true; };
  }, [supported]);
  useEffect(() => {
    if (!supported || connection !== 'connected') return;
    const controller = new AbortController();
    apiJSON(`${MATCH}/push`, { signal: controller.signal }).then(setConfig).catch(() => {});
    return () => controller.abort();
  }, [supported, connection]);
  async function enable() {
    if (busy || !auth.user || !registration || !config?.enabled || connection !== 'connected') return;
    setBusy(true); setError(''); setMessage(''); let created = null;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        throw new Error('Notifications not allowed. You can change browser site permissions.');
      }
      const key = asBytes(config.publicKey);
      let sub = await registration.pushManager.getSubscription();
      if (
        sub?.options?.applicationServerKey &&
        (sub.options.applicationServerKey.byteLength !== key.length ||
          !key.every((b, i) => new Uint8Array(sub.options.applicationServerKey)[i] === b))
      ) {
        await sub.unsubscribe(); sub = null;
      }
      if (!sub) {
        sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        created = sub;
      }
      await apiJSON(`${MATCH}/push/subscribe`, { token: auth.token, body: sub.toJSON() });
      setSubscribed(true); setMessage('Wicket alerts enabled on this device.');
    } catch (err) {
      if (created) await created.unsubscribe().catch(() => {});
      setSubscribed(Boolean(await registration.pushManager.getSubscription().catch(() => null)));
      setError(err.message || 'Could not enable alerts.');
    } finally {
      setBusy(false);
    }
  }
  async function disable() {
    if (busy || !registration) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const sub = await registration.pushManager.getSubscription();
      if (sub) {
        await sub.unsubscribe();
        if (auth.token && connection === 'connected') {
          await apiJSON(`${MATCH}/push/unsubscribe`, { token: auth.token, body: { endpoint: sub.endpoint } }).catch(() => {});
        }
      }
      setSubscribed(Boolean(await registration.pushManager.getSubscription()));
      setMessage('Wicket alerts disabled on this device.');
    } catch {
      setError('Could not disable alerts. Check browser notification settings.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel bonus-panel" aria-labelledby="alerts-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Never miss a wicket</p>
          <h2 id="alerts-heading">Wicket alerts</h2>
        </div>
        <span className={`fan-tag ${subscribed ? 'is-accent' : ''}`}>{subscribed ? 'Subscribed' : 'Opt-in'}</span>
      </div>
      <div className="bonus-body">
        <p>Get browser push notifications for live wickets, even with the match tab closed, while the server is running.</p>
        {!supported ? (
          <p className="ai-muted">This browser does not support Web Push here.</p>
        ) : config?.enabled === false && !subscribed ? (
          <p className="ai-muted">Push alerts are not configured on this server.</p>
        ) : (
          <>
            {!auth.user && !subscribed && <p className="ai-muted">Sign in to enable alerts.</p>}
            <div className="bonus-actions">
              <button
                type="button"
                className="primary-button"
                onClick={enable}
                disabled={!auth.user || busy || !registration || !config?.enabled || connection !== 'connected'}
              >
                {busy ? 'Updating…' : subscribed ? 'Refresh subscription' : 'Enable wicket alerts'}
              </button>
              {subscribed && (
                <button type="button" className="fan-secondary" onClick={disable} disabled={busy}>
                  Turn off
                </button>
              )}
            </div>
          </>
        )}
        {message && <p className="ai-muted" role="status">{message}</p>}
        {error && <p className="fan-error" role="alert">{error}</p>}
        <p className="ai-privacy">
          Device-specific alerts stay enabled after sign out. Turn them off here or in browser settings. Best-effort delivery within a shared notification budget; no alerts while the server is asleep.
        </p>
      </div>
    </section>
  );
}
