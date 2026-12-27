import { useState } from 'react';
import { useLiveMatch } from './useLiveMatch.js';
import { ballLabel, describeBall } from './liveMatchState.mjs';
import { AuthPanel, PredictionPanel, LeaderboardPanel, useFanAuth } from './FanFeatures.jsx';
import { ChatPanel, AskPanel, useCommentary } from './MatchAI.jsx';
import { InningsSummaryPanel, InstallPanel, WicketAlertsPanel } from './BonusFeatures.jsx';

const connectionLabels = {
  loading: 'Loading match', connecting: 'Connecting', connected: 'Connected',
  reconnecting: 'Reconnecting', offline: 'Offline',
};

function BallChip({ ball }) {
  const style = ball.isWicket ? 'wicket' : !ball.isLegal ? 'extra' : ball.runs >= 4 ? 'boundary' : '';
  return <span className={`ball-chip ${style}`} title={`Delivery ${ball.seq}: ${describeBall(ball)}`}>{ballLabel(ball)}</span>;
}

function Scoreboard({ match, balls, latestBall }) {
  const score = match.scoreboard;
  const latestInningsBall = [...balls].reverse().find(ball => ball.innings === match.innings);
  const displayOver = latestInningsBall?.over;
  const currentBalls = balls.filter(ball => ball.innings === match.innings && ball.over === displayOver);
  return (
    <section className="scoreboard" aria-labelledby="score-heading">
      <div className="score-top"><span className="eyebrow light">T10 · SIMULATED MATCH</span><span>Match {match.cycle} / Innings {match.inningsNumber}</span></div>
      <h1 id="score-heading">{match.battingTeam?.name?.replace(' (Simulated)', '')} <span>vs {match.bowlingTeam?.shortName}</span></h1>
      <div className="score-line">
        <div className="score-value" aria-label={`${score.runs} runs, ${score.wickets} wickets`}><span className="score-runs" key={`runs-${score.runs}`}>{score.runs}</span><span className="score-wickets" key={`wickets-${score.wickets}`}>/{score.wickets}</span></div>
        <div className="score-details"><strong>{score.overs}</strong> overs <span>Run rate <strong>{Number(score.runRate).toFixed(2)}</strong></span></div>
      </div>
      {score.target != null && <p className="chase">Target {score.target} · {Math.max(0, score.target - score.runs)} needed from {Math.max(0, match.oversPerInnings * 6 - score.legalBalls)} balls</p>}
      {latestBall?.inningsCompleted && <p className="chase">{latestBall.matchCompleted ? 'Match complete · next match starting' : 'Innings complete · change of innings'}</p>}
      <div className="over-strip">
        <span>{displayOver ? `OVER ${displayOver}` : 'NEXT OVER'}</span>
        <div className="ball-row">{currentBalls.length ? currentBalls.map(ball => <BallChip key={ball.seq} ball={ball} />) : <span className="quiet-light">Waiting for deliveries</span>}</div>
      </div>
    </section>
  );
}

function Scorecard({ match }) {
  return (
    <section className="panel" aria-labelledby="batting-heading">
      <div className="panel-heading"><div><p className="eyebrow">Scorecard</p><h2 id="batting-heading">Batting</h2></div><span className="muted">{match.battingTeam?.shortName}</span></div>
      <div className="table-wrap">
        <table><thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
          <tbody>{match.batters.map(batter => <tr key={batter.id}><th scope="row">{batter.name}<small>{batter.out ? 'Out' : batter.onStrike ? 'On strike' : 'Not out'}</small></th><td className="strong">{batter.runs}</td><td>{batter.balls}</td><td>{batter.fours}</td><td>{batter.sixes}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="panel-footer"><span>Extras <strong>{match.scoreboard.extras}</strong></span><span>Total <strong>{match.scoreboard.runs}/{match.scoreboard.wickets}</strong></span></div>
    </section>
  );
}

function DeliveryFeed({ balls, commentary }) {
  const [expanded, setExpanded] = useState(false);
  const rows = [...balls].reverse().slice(0, expanded ? 80 : 16);
  return (
    <section className="panel feed" aria-labelledby="feed-heading">
      <div className="panel-heading"><div><p className="eyebrow">Ball by ball</p><h2 id="feed-heading">Live match feed</h2></div><span className="muted">Latest first</span></div>
      {rows.length === 0 ? <p className="empty">No deliveries yet. The next ball will appear here automatically.</p> :
        <ol className="feed-list">{rows.map(ball => {
          const line = ball.commentary || commentary.get(ball.seq);
          return <li key={ball.seq}>
          <div className="feed-position"><strong>{ball.score.overs}</strong><span>#{ball.seq}</span></div>
          <BallChip ball={ball} />
          <div className="feed-copy"><p>{line?.text || describeBall(ball)}</p><small>{line ? <span className="commentary-ai-label" title={`AI-selected factual wording via ${line.provider}`}>✦ AI</span> : <span className="commentary-note">Facts · </span>}Innings {ball.inningsNumber} · {ball.score.runs}/{ball.score.wickets}{ball.overCompleted ? ' · Over complete' : ''}</small></div>
        </li>; })}</ol>}
      {balls.length > 16 && <button className="text-button" onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer deliveries' : 'Show more recent deliveries'}</button>}
      <p className="feed-note">AI commentary uses validated, cached model wording and actual ball facts. Scores never wait for AI; factual text is shown when commentary is pending.</p>
    </section>
  );
}

export default function App() {
  const { view, connection, error, retry, subscribe } = useLiveMatch();
  const auth = useFanAuth(connection);
  const commentary = useCommentary(view, connection, subscribe);
  const connected = connection === 'connected';
  return (
    <div className="app-shell">
      <a className="skip-link" href="#match-content">Skip to match</a>
      <header className="site-header"><div className="header-inner">
        <div className="brand"><span className="brand-mark" aria-hidden="true">K</span><span>Krikbuzz <strong>Live</strong><small>THE MATCH CENTRE</small></span></div>
        <span className={`connection ${connected ? 'is-connected' : ''}`} role="status" data-testid="connection-badge"><i aria-hidden="true" />{connectionLabels[connection]}</span>
      </div></header>
      <main id="match-content" className="match-content">
        <div className="match-intro"><div><p className="eyebrow">Match centre / Demo</p><h2>Every ball. As it happens.</h2></div><span className="simulation-tag">Simulated cricket</span></div>
        {error && <div className="notice" role="status"><p>{error}</p><button onClick={retry}>Reload match</button></div>}
        {!view ? <section className="panel loading-panel" aria-busy={connection === 'loading'}><h1>{connection === 'offline' ? 'You are offline' : 'Getting the match ready'}</h1><p>{connection === 'offline' ? 'Reconnect to the internet to load the scoreboard.' : 'Connecting to the live score service. Scores will appear once data is available.'}</p>{connection !== 'loading' && <button className="primary-button" onClick={retry}>Retry</button>}</section> : <>
          {!connected && <div className="offline-snapshot" role="status"><strong>Last known score.</strong> {view.cachedAt ? `Saved ${new Date(view.cachedAt).toLocaleString()}. ` : ''}Live interactions are paused until the connection returns.</div>}
          <Scoreboard match={view.match} balls={view.balls} latestBall={view.latestBall} />
          <div className="stream-meta"><span>{connected ? 'WebSocket connected' : 'Last known score'} · Delivery #{view.lastSeq}</span><span>{view.recovered > 0 ? `${view.recovered} deliveries applied since reconnect` : 'Updates automatically'}</span></div>
          <nav className="match-section-nav" aria-label="Match centre sections"><a href="#feed-heading">Ball by ball</a><a href="#prediction-heading">Predict</a><a href="#leaderboard-heading">Leaderboard</a><a href="#chat-heading">Fan chat</a><a href="#ask-heading">Ask the match ✦</a><a href="#summary-heading">Innings review</a></nav>
          <div className="match-grid"><div><DeliveryFeed balls={view.balls} commentary={commentary} /><ChatPanel auth={auth} connection={connection} subscribe={subscribe} /><InningsSummaryPanel view={view} connection={connection} subscribe={subscribe} /></div><aside><Scorecard match={view.match} /><AuthPanel auth={auth} /><PredictionPanel key={auth.user?.id || 'guest'} auth={auth} match={view.match} connection={connection} subscribe={subscribe} /><LeaderboardPanel connection={connection} subscribe={subscribe} user={auth.user} /><AskPanel auth={auth} connection={connection} /><WicketAlertsPanel auth={auth} connection={connection} /><InstallPanel /></aside></div>
        </>}
      </main>
      <footer className="site-footer">Krikbuzz Live · Simulated matches, not real-world cricket scores.</footer>
    </div>
  );
}
