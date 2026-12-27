import { useMemo } from 'react';

function buildCoverageInfo(match, inningsBalls) {
  const expectedBalls = (match.scoreboard?.legalBalls || 0) + inningsBalls.filter(b => !b.isLegal).length;
  const covered = inningsBalls.length;
  const hasGap = inningsBalls.length > 0 && (
    inningsBalls[0].over > 1 ||
    (inningsBalls[0].attemptInOver != null && inningsBalls[0].attemptInOver > 1)
  );
  const isPartial = hasGap || covered < expectedBalls;
  return { covered, expectedBalls, isPartial };
}

function RunProgressionChart({ overTotals, oversPerInnings }) {
  const points = useMemo(() => {
    const sorted = [...overTotals].sort((a, b) => a.over - b.over);
    let cumulative = 0;
    return sorted.map(row => {
      cumulative += row.runs;
      return {
        over: row.over,
        runs: row.runs,
        total: cumulative,
        wickets: row.wickets,
      };
    });
  }, [overTotals]);

  if (points.length === 0) {
    return <p className="chart-empty">Progression will plot once the first over gets underway.</p>;
  }

  const width = 460;
  const height = 165;
  const pad = { top: 18, right: 16, bottom: 28, left: 34 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxOver = Math.max(oversPerInnings || 10, points[points.length - 1].over);
  const maxRuns = Math.max(12, Math.ceil((points[points.length - 1].total + 6) / 10) * 10);

  const xFor = over => pad.left + (over / maxOver) * innerW;
  const yFor = val => pad.top + innerH - (val / maxRuns) * innerH;

  const coords = [{ x: xFor(0), y: yFor(0) }, ...points.map(p => ({ ...p, x: xFor(p.over), y: yFor(p.total) }))];
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${yFor(0).toFixed(1)} L ${xFor(0).toFixed(1)} ${yFor(0).toFixed(1)} Z`;

  const yTicks = [0, Math.round(maxRuns / 2), maxRuns];

  return (
    <div className="svg-chart-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="analytics-svg"
        role="img"
        aria-label={`Cumulative runs progression across ${points.length} overs, currently ${points[points.length - 1].total} runs`}
      >
        <defs>
          <linearGradient id="runAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
            <stop offset="100%" stopColor="var(--emerald)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map(tick => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yFor(tick)}
              y2={yFor(tick)}
              stroke="var(--chart-grid)"
              strokeDasharray="3 4"
            />
            <text
              x={pad.left - 8}
              y={yFor(tick) + 3.5}
              textAnchor="end"
              fill="var(--text-secondary)"
              fontSize="10"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {tick}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="url(#runAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map(p => (
          <g key={p.over}>
            <circle
              cx={xFor(p.over)}
              cy={yFor(p.total)}
              r={p.wickets > 0 ? 5.2 : 3.4}
              fill={p.wickets > 0 ? 'var(--danger)' : 'var(--bg-main)'}
              stroke={p.wickets > 0 ? '#FFFFFF' : 'var(--accent)'}
              strokeWidth="1.8"
            >
              <title>{`Over ${p.over}: ${p.total} total (${p.runs} runs${p.wickets ? `, ${p.wickets} wkt` : ''})`}</title>
            </circle>
            <text
              x={xFor(p.over)}
              y={height - 8}
              textAnchor="middle"
              fill="var(--text-secondary)"
              fontSize="9.5"
            >
              {p.over}
            </text>
          </g>
        ))}
      </svg>
      <div className="chart-legend">
        <span><i className="legend-dot is-accent" /> Cumulative runs</span>
        <span><i className="legend-dot is-wicket" /> Wicket over</span>
      </div>
    </div>
  );
}

function OverBarsChart({ overTotals }) {
  const sorted = useMemo(() => [...overTotals].sort((a, b) => a.over - b.over), [overTotals]);
  if (sorted.length === 0) {
    return <p className="chart-empty">Over-by-over scoring bars will appear after the first ball.</p>;
  }
  const maxOverRuns = Math.max(6, ...sorted.map(o => o.runs));

  return (
    <div className="over-bars-grid" role="list" aria-label="Runs scored per over">
      {sorted.map(row => {
        const pct = Math.max(8, Math.round((row.runs / maxOverRuns) * 100));
        return (
          <div className="over-bar-col" key={row.over} role="listitem">
            <span className="over-bar-val">{row.runs}</span>
            <div className="over-bar-track">
              <div
                className={`over-bar-fill ${row.runs >= 12 ? 'is-big' : ''} ${row.wickets > 0 ? 'has-wicket' : ''}`}
                style={{ height: `${pct}%` }}
                title={`Over ${row.over}: ${row.runs} runs, ${row.wickets} wicket${row.wickets === 1 ? '' : 's'}`}
              />
            </div>
            <span className="over-bar-label">
              {row.over}
              {row.wickets > 0 && <em className="wicket-pip" title={`${row.wickets} wicket(s)`}>W</em>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function AnalyticsPanels({ view }) {
  const { match, balls } = view;
  const inningsBalls = useMemo(
    () => balls.filter(b => b.innings === match.innings && b.cycle === match.cycle),
    [balls, match.innings, match.cycle]
  );

  const coverage = useMemo(() => buildCoverageInfo(match, inningsBalls), [match, inningsBalls]);

  const breakdown = useMemo(() => {
    let fours = 0;
    let sixes = 0;
    let dots = 0;
    let extras = 0;
    let wickets = 0;
    for (const ball of inningsBalls) {
      if (ball.batterRuns === 4) fours += 1;
      if (ball.batterRuns === 6) sixes += 1;
      if (ball.runs === 0 && ball.isLegal) dots += 1;
      if (ball.extraRuns > 0) extras += ball.extraRuns;
      if (ball.isWicket) wickets += 1;
    }
    return { fours, sixes, dots, extras, wickets };
  }, [inningsBalls]);

  return (
    <section id="stats-section" className="panel analytics-panel" aria-labelledby="analytics-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Match analytics</p>
          <h2 id="analytics-heading">Innings pulse</h2>
        </div>
        <span className="analytics-tag">
          Innings {match.inningsNumber} · {match.overTotals.length} {match.overTotals.length === 1 ? 'over' : 'overs'}
        </span>
      </div>

      <div className="analytics-body" key={`inn-${match.cycle}-${match.innings}`}>
        <div className="analytics-charts-grid">
          <div className="analytics-card">
            <div className="analytics-card-head">
              <h3>Run progression</h3>
              <span className="muted">Full innings totals</span>
            </div>
            <div className="chart-slot progression-slot"><RunProgressionChart overTotals={match.overTotals} oversPerInnings={match.oversPerInnings} /></div>
          </div>

          <div className="analytics-card">
            <div className="analytics-card-head">
              <h3>Over by over</h3>
              <span className="muted">Runs per over</span>
            </div>
            <div className="chart-slot bars-slot"><OverBarsChart overTotals={match.overTotals} /></div>
          </div>
        </div>

        <div className="analytics-breakdown">
          <div className="analytics-card-head">
            <h3>Boundary &amp; delivery breakdown</h3>
            <span className={`coverage-badge ${coverage.isPartial ? 'is-partial' : ''}`}>
              {inningsBalls.length === 0
                ? 'No balls yet'
                : coverage.isPartial
                  ? `Recent ${coverage.covered} deliveries`
                  : `All ${coverage.covered} deliveries`}
            </span>
          </div>

          <div className="stat-tiles-row">
            <div className="stat-tile is-four">
              <span>4s</span>
              <strong>{breakdown.fours}</strong>
            </div>
            <div className="stat-tile is-six">
              <span>6s</span>
              <strong>{breakdown.sixes}</strong>
            </div>
            <div className="stat-tile">
              <span>Dots</span>
              <strong>{breakdown.dots}</strong>
            </div>
            <div className="stat-tile is-extra">
              <span>Extras</span>
              <strong>{match.scoreboard.extras}</strong>
            </div>
            <div className="stat-tile is-wicket">
              <span>Wickets</span>
              <strong>{breakdown.wickets}</strong>
            </div>
          </div>

          <p className="coverage-note" tabIndex={0}>
            {coverage.isPartial && inningsBalls.length > 0
              ? `4s, 6s, dots, and wickets cover ${coverage.covered} recent deliveries for Innings ${match.inningsNumber}. Team extras (${match.scoreboard.extras}) use the server scoreboard.`
              : 'Delivery counts cover the loaded innings; team extras use the server scoreboard.'}
          </p>
        </div>
      </div>
    </section>
  );
}
