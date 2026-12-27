import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLiveMatch } from './useLiveMatch.js';
import { describeBall } from './liveMatchState.mjs';
import { AuthPanel, PredictionPanel, LeaderboardPanel, useFanAuth } from './FanFeatures.jsx';
import { ChatPanel, AskPanel, useCommentary } from './MatchAI.jsx';
import { InningsSummaryPanel, InstallPanel, WicketAlertsPanel } from './BonusFeatures.jsx';
import { BallChip, ScoreboardHero } from './ScoreboardHero.jsx';
import { AnalyticsPanels } from './AnalyticsPanels.jsx';
import { StadiumSoundControls, useStadiumSound } from './StadiumSound.jsx';
import { celebrationFor } from './stadiumEffects.mjs';

const connectionLabels = {
  loading: 'Loading match',
  connecting: 'Connecting',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
};

const THEME_KEY = 'krikbuzz.theme';

function readInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* ignore storage errors */ }
  return 'dark';
}

function Scorecard({ match }) {
  const maxRuns = Math.max(1, ...match.batters.map(b => b.runs || 0));
  return (
    <section id="scorecard-section" className="panel" aria-labelledby="batting-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Scorecard</p>
          <h2 id="batting-heading">Batting</h2>
        </div>
        <span className="muted-pill">{match.battingTeam?.shortName}</span>
      </div>
      <div className="table-wrap scorecard-viewport" tabIndex={0} role="region" aria-label="Batting statistics, scroll for more">
        <table className="scorecard-table">
          <thead>
            <tr>
              <th scope="col">Batter</th>
              <th scope="col">R</th>
              <th scope="col">B</th>
              <th scope="col">4s</th>
              <th scope="col">6s</th>
              <th scope="col">SR</th>
            </tr>
          </thead>
          <tbody>
            {match.batters.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty-cell">Waiting for batters to take strike.</td>
              </tr>
            ) : (
              match.batters.map(batter => {
                const sr = batter.balls > 0 ? ((batter.runs / batter.balls) * 100).toFixed(0) : '0';
                const pct = Math.min(100, Math.round((batter.runs / maxRuns) * 100));
                return (
                  <tr
                    key={batter.id}
                    className={batter.onStrike && !batter.out ? 'is-striker' : batter.out ? 'is-out' : ''}
                  >
                    <th scope="row">
                      <div className="batter-name-row">
                        <span>{batter.name}</span>
                        {batter.onStrike && !batter.out && (
                          <span className="strike-dot" title="On strike" aria-label="On strike" />
                        )}
                      </div>
                      <small>{batter.out ? 'Out' : batter.onStrike ? 'On strike' : 'Not out'}</small>
                      <div className="batter-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    </th>
                    <td className="strong">{batter.runs}</td>
                    <td>{batter.balls}</td>
                    <td>{batter.fours}</td>
                    <td>{batter.sixes}</td>
                    <td className="sr-cell">{sr}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="panel-footer">
        <span>Extras <strong>{match.scoreboard.extras}</strong></span>
        <span>Total <strong>{match.scoreboard.runs}/{match.scoreboard.wickets}</strong></span>
      </div>
    </section>
  );
}

function DeliveryFeed({ balls, commentary }) {
  const [expanded, setExpanded] = useState(false);
  const rows = [...balls].reverse().slice(0, expanded ? 80 : 16);
  const feedViewport = useRef(null);
  const followingLatest = useRef(true);
  useLayoutEffect(() => {
    if (followingLatest.current && feedViewport.current) feedViewport.current.scrollTop = 0;
  }, [rows[0]?.seq, commentary]);
  return (
    <section id="feed-section" className="panel feed" aria-labelledby="feed-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Ball by ball</p>
          <h2 id="feed-heading">Live match feed</h2>
        </div>
        <span className="muted-pill">Latest first</span>
      </div>
      <div className="feed-viewport" ref={feedViewport} tabIndex={0} role="region" aria-label="Recent deliveries, scroll for more" onScroll={e => { followingLatest.current = e.currentTarget.scrollTop < 12; }}>
      {rows.length === 0 ? (
        <p className="empty">No deliveries yet. The next ball will appear here automatically.</p>
      ) : (
        <ol className="feed-list">
          {rows.map((ball, idx) => {
            const line = ball.commentary || commentary.get(ball.seq);
            const rowKind = ball.isWicket
              ? 'row-wicket'
              : ball.batterRuns === 6
                ? 'row-six'
                : ball.batterRuns === 4
                  ? 'row-four'
                  : !ball.isLegal
                    ? 'row-extra'
                    : ball.runs === 0
                      ? 'row-dot'
                      : 'row-run';
            return (
              <li key={ball.seq} className={`feed-item ${rowKind} ${idx === 0 ? 'is-newest' : ''}`}>
                <div className="feed-position">
                  <strong>{ball.score.overs}</strong>
                  <span>#{ball.seq}</span>
                </div>
                <BallChip ball={ball} isLatest={idx === 0} />
                <div className="feed-copy">
                  <p>{line?.text || describeBall(ball)}</p>
                  <small>
                    {line ? (
                      <span className="commentary-ai-label" title={`AI-selected factual wording via ${line.provider}`}>
                        ✦ AI
                      </span>
                    ) : (
                      <span className="commentary-note">Facts</span>
                    )}
                    <span>
                      Innings {ball.inningsNumber} · {ball.score.runs}/{ball.score.wickets}
                      {ball.overCompleted ? ' · Over complete' : ''}
                    </span>
                  </small>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      </div>
      <button type="button" className="text-button" disabled={balls.length <= 16 && !expanded} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? 'Show latest 16 deliveries' : `Show more recent deliveries (${balls.length})`}
      </button>
      <p className="feed-note">
        AI commentary uses validated, cached model wording and actual ball facts. Scores never wait for AI; factual text is shown when commentary is pending.
      </p>
    </section>
  );
}

function LoadingSkeleton({ connection, retry }) {
  return (
    <section className="panel loading-panel" aria-busy={connection === 'loading'}>
      {connection === 'loading' ? (
        <div className="skeleton-stack" aria-label="Loading match data">
          <div className="skeleton-hero" />
          <div className="skeleton-row">
            <div className="skeleton-block" />
            <div className="skeleton-block" />
          </div>
          <p className="loading-caption">Connecting to the live score service. Scores will appear once data is available.</p>
        </div>
      ) : (
        <>
          <h1>{connection === 'offline' ? 'You are offline' : 'Getting the match ready'}</h1>
          <p>
            {connection === 'offline'
              ? 'Reconnect to the internet to load the scoreboard.'
              : 'Connecting to the live score service. Scores will appear once data is available.'}
          </p>
          <button type="button" className="primary-button" onClick={retry}>Retry</button>
        </>
      )}
    </section>
  );
}

const NAV_ITEMS = [
  { id: 'live', label: 'Live', href: '#live-section' },
  { id: 'stats', label: 'Stats', href: '#stats-section' },
  { id: 'predict', label: 'Predict', href: '#prediction-heading' },
  { id: 'chat', label: 'Chat', href: '#chat-heading' },
  { id: 'ai', label: 'AI', href: '#ask-heading' },
];

function NavIcon({ id }) {
  if (id === 'live') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="2.5" fill="currentColor" />
        <path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2" />
      </svg>
    );
  }
  if (id === 'stats') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 20h16M7 16v-5M12 16V7M17 16v-3" />
      </svg>
    );
  }
  if (id === 'predict') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  }
  if (id === 'chat') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3Z" />
    </svg>
  );
}

export default function App() {
  const { view, connection, error, retry, subscribe, liveBall } = useLiveMatch();
  const sound = useStadiumSound();
  const playSound = sound.play;
  const playReward = useCallback(() => playSound('prediction'), [playSound]);
  useEffect(() => subscribe(event => {
    if (event.type !== 'stadium_ball') return;
    const celebration = celebrationFor(event.ball);
    if (celebration) playSound(celebration.type);
  }), [subscribe, playSound]);
  const auth = useFanAuth(connection);
  const commentary = useCommentary(view, connection, subscribe);
  const [theme, setTheme] = useState(readInitialTheme);
  const [activeNav, setActiveNav] = useState('live');
  const connected = connection === 'connected';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#F2F6F3' : '#07130E');
  }, [theme]);

  function toggleTheme() {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  }

  function jumpToAccount() {
    const el = document.getElementById('fan-heading');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#match-content">Skip to match</a>

      <header className="site-header">
        <div className="header-inner">
          <a href="#match-content" className="brand" aria-label="Krikbuzz Live home">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 36 36" width="24" height="24" fill="none">
                <path d="M9 6h6v10.2L25.5 6h7L20 18l13 12h-7.4L15 19.6V30H9V6z" fill="currentColor" />
                <circle cx="29" cy="8" r="3.2" fill="#07130E" opacity="0.22" />
              </svg>
            </span>
            <span className="brand-text">
              Krikbuzz <strong>Live</strong>
              <small>BROADCAST MATCH CENTRE</small>
            </span>
          </a>

          {view && (
            <nav className="desktop-nav" aria-label="Primary sections">
              {NAV_ITEMS.map(item => (
                <a
                  key={item.id}
                  href={item.href}
                  className={activeNav === item.id ? 'is-active' : ''}
                  onClick={() => setActiveNav(item.id)}
                >
                  {item.label}
                </a>
              ))}
            </nav>
          )}

          <div className="header-actions">
            <span
              className={`connection status-${connection}`}
              role="status"
              data-testid="connection-badge"
            >
              <i aria-hidden="true" />
              <span className="connection-text">{connectionLabels[connection]}</span>
            </span>

            <button
              type="button"
              className="icon-button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              data-testid="theme-toggle"
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className={`account-chip ${auth.user ? 'is-signed-in' : ''}`}
              onClick={jumpToAccount}
              aria-label={auth.user ? `Account: ${auth.user.name}` : 'Sign in or create account'}
            >
              {auth.user ? (
                <>
                  <span className="account-avatar" aria-hidden="true">
                    {auth.user.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="account-label">{auth.user.name.split(' ')[0]}</span>
                </>
              ) : (
                <>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  <span className="account-label">Sign in</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="match-content" className="match-content">
        {error && (
          <div className="notice" role="status">
            <p>{error}</p>
            <button type="button" onClick={retry}>Reload match</button>
          </div>
        )}

        {!view ? (
          <LoadingSkeleton connection={connection} retry={retry} />
        ) : (
          <>
            {!connected && (
              <div className={`offline-snapshot status-${connection}`} role="status">
                <div className="offline-snapshot-icon" aria-hidden="true">
                  {connection === 'offline' ? '⚡' : '↻'}
                </div>
                <div>
                  <strong>
                    {connection === 'offline'
                      ? 'Offline · Last known score'
                      : connection === 'reconnecting'
                        ? 'Reconnecting · Last known score'
                        : 'Syncing live feed · Last known score'}
                  </strong>
                  <p>
                    {view.cachedAt ? `Saved ${new Date(view.cachedAt).toLocaleString()}. ` : ''}
                    Live predictions, chat, and AI queries pause until the connection returns.
                  </p>
                </div>
              </div>
            )}

            <ScoreboardHero view={view} connection={connection} liveBall={liveBall} />
            <StadiumSoundControls sound={sound} />

            <div className="stream-meta">
              <span className="stream-meta-left">
                <span className={`meta-dot ${connected ? 'is-live' : ''}`} aria-hidden="true" />
                {connected ? 'WebSocket connected' : connectionLabels[connection]} · Delivery #{view.lastSeq}
              </span>
              <span>
                {view.recovered > 0
                  ? `${view.recovered} deliveries applied since reconnect`
                  : 'Real-time updates active'}
              </span>
            </div>

            <div className="match-grid">
              <div className="main-column">
                <AnalyticsPanels view={view} />
                <DeliveryFeed balls={view.balls} commentary={commentary} />
                <ChatPanel auth={auth} connection={connection} subscribe={subscribe} />
                <InningsSummaryPanel view={view} connection={connection} subscribe={subscribe} />
              </div>

              <aside className="side-column">
                <Scorecard match={view.match} />
                <AuthPanel auth={auth} />
                <PredictionPanel
                  key={auth.user?.id || 'guest'}
                  auth={auth}
                  match={view.match}
                  onReward={playReward}
                  connection={connection}
                  subscribe={subscribe}
                />
                <LeaderboardPanel connection={connection} subscribe={subscribe} user={auth.user} />
                <AskPanel auth={auth} connection={connection} />
                <WicketAlertsPanel auth={auth} connection={connection} />
                <InstallPanel />
              </aside>
            </div>
          </>
        )}
      </main>

      <footer className="site-footer">
        Krikbuzz Live · Simulated cricket broadcast platform — not real-world match scores.
      </footer>

      {view && (
        <nav className="mobile-bottom-nav" aria-label="Mobile section navigation">
          {NAV_ITEMS.map(item => (
            <a
              key={item.id}
              href={item.href}
              className={activeNav === item.id ? 'is-active' : ''}
              onClick={() => setActiveNav(item.id)}
            >
              <NavIcon id={item.id} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
