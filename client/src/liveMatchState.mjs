// The server owns the team score. Only the display statistics are accumulated here.
export const FEED_LIMIT = 80;
export function createLiveView(match, history) {
  if (!match || !Number.isSafeInteger(match.lastSeq) || match.lastSeq < 0) {
    throw new Error('Invalid match snapshot');
  }
  return {
    match,
    balls: history.filter(b => b.matchId === match.id && b.seq <= match.lastSeq)
      .sort((a, b) => a.seq - b.seq).slice(-FEED_LIMIT),
    lastSeq: match.lastSeq,
    recovered: 0,
    latestBall: null,
  };
}

function updateBatters(previous, ball) {
  const rows = previous.map(row => ({ ...row }));
  for (const player of [ball.striker, ball.nonStriker]) {
    if (player?.id && !rows.some(row => row.id === player.id)) {
      rows.push({ ...player, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
    }
  }
  const batter = rows.find(row => row.id === ball.striker?.id);
  if (batter) {
    batter.runs += ball.batterRuns;
    // Mirrors the backend's simplified balls-faced rule (wides excluded).
    if (ball.outcome !== 'WD') batter.balls += 1;
    if (ball.batterRuns === 4) batter.fours += 1;
    if (ball.batterRuns === 6) batter.sixes += 1;
    if (ball.isWicket) batter.out = true;
  }
  return rows;
}

export function applyLiveBall(view, ball) {
  if (ball.matchId !== view.match.id || !Number.isSafeInteger(ball.seq)) {
    throw new Error('Invalid delivery');
  }
  if (ball.seq <= view.lastSeq) return view;
  if (ball.seq !== view.lastSeq + 1) throw new Error('Delivery sequence gap');
  if (!ball.score || !ball.striker || !ball.nonStriker) throw new Error('Incomplete delivery');
  const old = view.match;
  const sameInnings = old.innings === ball.innings && old.cycle === ball.cycle;
  const battingIndex = (ball.cycle - 1 + ball.inningsNumber - 1) % 2;
  const overTotals = sameInnings ? old.overTotals.map(row => ({ ...row })) : [];
  let over = overTotals.find(row => row.over === ball.over);
  if (!over) {
    over = { over: ball.over, runs: 0, wickets: 0, legalBalls: 0, completed: false };
    overTotals.push(over);
  }
  over.runs += ball.runs;
  over.wickets += Number(ball.isWicket);
  over.legalBalls += Number(ball.isLegal);
  over.completed = ball.overCompleted || ball.inningsCompleted;
  const match = {
    ...old,
    cycle: ball.cycle, cycleStartSeq: ball.cycleStartSeq,
    innings: ball.innings, inningsNumber: ball.inningsNumber,
    lastSeq: ball.seq,
    battingTeam: old.teams[battingIndex], bowlingTeam: old.teams[1 - battingIndex],
    currentOver: ball.overCompleted ? ball.over + 1 : ball.over,
    overAttemptCount: ball.overCompleted ? 0 : ball.attemptInOver,
    scoreboard: { ...ball.score, extras: (sameInnings ? old.scoreboard.extras : 0) + ball.extraRuns },
    batters: updateBatters(sameInnings ? old.batters : [], ball),
    overTotals,
  };
  return { ...view, match, lastSeq: ball.seq, latestBall: ball,
    balls: [...view.balls, ball].slice(-FEED_LIMIT) };
}

export function ballLabel(ball) {
  if (ball.isWicket) return 'W';
  if (ball.outcome === 'WD') return ball.runs === 1 ? 'Wd' : `${ball.runs}Wd`;
  if (ball.outcome === 'NB') return ball.runs === 1 ? 'Nb' : `Nb+${ball.batterRuns}`;
  return String(ball.runs);
}

// Factual event descriptions, NOT AI commentary.
export function describeBall(ball) {
  const batter = ball.striker?.name || 'Batter';
  if (ball.isWicket) return `${batter} is out.`;
  if (ball.outcome === 'WD') return `Wide. ${ball.extraRuns} extra ${ball.extraRuns === 1 ? 'run' : 'runs'}.`;
  if (ball.outcome === 'NB') return `No-ball. ${ball.runs} total ${ball.runs === 1 ? 'run' : 'runs'}. Free hit next.`;
  const text = ball.runs === 0 ? `${batter} scores no run.` : `${batter} scores ${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}.`;
  return ball.freeHit ? `Free hit. ${text}` : text;
}
