import { useEffect, useRef, useState } from 'react';
import { celebrationFor } from './stadiumEffects.mjs';
import { ballLabel, describeBall } from './liveMatchState.mjs';
import { TeamBadge } from './TeamBadge.jsx';

export function BallChip({ ball, isLatest = false }) {
  const type = ball.isWicket
    ? 'wicket'
    : !ball.isLegal
      ? 'extra'
      : ball.batterRuns === 6
        ? 'six'
        : ball.batterRuns === 4
          ? 'four'
          : ball.runs === 0
            ? 'dot'
            : 'run';
  return (
    <span
      className={`ball-chip ball-${type} ${isLatest ? 'is-latest' : ''}`}
      title={`Delivery ${ball.seq}: ${describeBall(ball)}`}
    >
      {ballLabel(ball)}
    </span>
  );
}

export function ScoreboardHero({ view, connection, liveBall }) {
  const { match, balls, latestBall } = view;
  const score = match.scoreboard;
  const latestInningsBall = [...balls].reverse().find(ball => ball.innings === match.innings);
  const displayOver = latestInningsBall?.over;
  const currentBalls = balls.filter(ball => ball.innings === match.innings && ball.over === displayOver);

  const overRow = useRef(null);
  useEffect(() => {
    const row = overRow.current;
    if (row) row.scrollLeft = row.scrollWidth;
  }, [latestInningsBall?.seq]);

  const totalBalls = Math.max(1, (match.oversPerInnings || 10) * 6);
  const progressPct = Math.min(100, Math.round((score.legalBalls / totalBalls) * 100));
  const remainingBalls = Math.max(0, totalBalls - score.legalBalls);
  const runsNeeded = score.target != null ? Math.max(0, score.target - score.runs) : null;
  const requiredRate =
    runsNeeded != null && remainingBalls > 0 ? ((runsNeeded / remainingBalls) * 6).toFixed(2) : null;

  // A separate live-only presentation signal is independent of replay counters.
  const [celebration, setCelebration] = useState(null);
  useEffect(() => {
    const event = connection === 'connected' ? celebrationFor(liveBall) : null;
    setCelebration(event);
    if (!event) return;
    const timer = setTimeout(() => setCelebration(null), 2400);
    return () => clearTimeout(timer);
  }, [liveBall, connection]);

  const battingName = match.battingTeam?.name?.replace(' (Simulated)', '') || 'Batting Team';
  const bowlingName = match.bowlingTeam?.name?.replace(' (Simulated)', '') || 'Bowling Team';

  return (
    <section
      id="live-section"
      className={`scoreboard-hero ${celebration ? `celebrate-${celebration.type}` : ''}`}
      aria-labelledby="score-heading"
    >
      <div className="hero-glow" aria-hidden="true" />

      <div className="hero-event-slot">
        {celebration ? (
          <div key={celebration.seq} className={`hero-celebration celebration-${celebration.type}`} role="status" aria-live="polite">
            <strong>{celebration.label}</strong>
            <span>{celebration.detail}</span>
          </div>
        ) : <span className="hero-event-idle">{connection === 'connected' ? 'Live delivery updates' : 'Last known match score'}</span>}
      </div>

      <div className="hero-top">
        <div className="hero-badges">
          <span className="pill-live">
            <i aria-hidden="true" />
            {connection === 'connected' ? 'LIVE BROADCAST' : 'SAVED SCORE'}
          </span>
          <span className="pill-sim">T{match.oversPerInnings || 10} · Simulated Match</span>
        </div>
        <span className="hero-meta-id">
          Match {match.cycle} · Innings {match.inningsNumber}
        </span>
      </div>

      <div className="hero-matchup">
        <div className="team-side is-batting">
          <TeamBadge team={match.battingTeam} size={48} />
          <div className="team-copy">
            <span className="team-role">Batting</span>
            <h1 id="score-heading">{battingName}</h1>
          </div>
        </div>

        <span className="matchup-vs" aria-hidden="true">VS</span>

        <div className="team-side is-bowling">
          <div className="team-copy team-copy-right">
            <span className="team-role">Bowling</span>
            <span className="team-name-secondary">{bowlingName}</span>
          </div>
          <TeamBadge team={match.bowlingTeam} size={44} />
        </div>
      </div>

      <div className="hero-score-grid">
        <div className="hero-score-main">
          <div className="score-value" aria-label={`${score.runs} runs, ${score.wickets} wickets`}>
            <span className="score-runs" key={`r-${score.runs}`}>{score.runs}</span>
            <span className="score-wickets" key={`w-${score.wickets}`}>/{score.wickets}</span>
          </div>
          <div className="hero-overs">
            <strong>{score.overs}</strong>
            <span> / {match.oversPerInnings || 10}.0 overs</span>
          </div>
        </div>

        <div className="hero-kpis">
          <div className="kpi-chip">
            <span>CRR</span>
            <strong>{Number(score.runRate).toFixed(2)}</strong>
          </div>
          <div className="kpi-chip">
            <span>Extras</span>
            <strong>{score.extras}</strong>
          </div>
          <div className={`kpi-chip ${requiredRate != null ? 'is-accent' : ''}`}>
            <span>RRR</span>
            <strong>{requiredRate ?? '—'}</strong>
          </div>
        </div>
      </div>

      <div className={`hero-chase ${latestBall?.inningsCompleted ? 'is-complete' : ''}`}>
        <span className="chase-badge">{score.target != null ? 'CHASE' : 'STATUS'}</span>
        <div className="hero-chase-copy">
          <p>{score.target != null ? <>
            Target <strong>{score.target}</strong> · Need <strong>{runsNeeded}</strong> from{' '}
            <strong>{remainingBalls}</strong> {remainingBalls === 1 ? 'ball' : 'balls'}
          </> : 'First innings · setting the target'}</p>
          <p className="hero-innings-status">{latestBall?.inningsCompleted
            ? (latestBall.matchCompleted ? 'Match complete · next match soon' : 'Innings complete · change of innings')
            : 'Innings in progress'}</p>
        </div>
      </div>

      <div className="innings-progress">
        <div className="progress-labels">
          <span>Innings progress</span>
          <span>
            {score.legalBalls} / {totalBalls} legal balls ({progressPct}%)
          </span>
        </div>
        <div className="progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Innings progress">
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="over-strip">
        <span className="over-label">{displayOver ? `OVER ${displayOver}` : 'NEXT OVER'}</span>
        <div className="ball-row" ref={overRow} tabIndex={0} role="region" aria-label="Current over deliveries, scroll horizontally for more">
          {currentBalls.length ? (
            currentBalls.map((ball, idx) => (
              <BallChip key={ball.seq} ball={ball} isLatest={idx === currentBalls.length - 1} />
            ))
          ) : (
            <span className="quiet-light">Waiting for deliveries</span>
          )}
        </div>
      </div>
    </section>
  );
}
