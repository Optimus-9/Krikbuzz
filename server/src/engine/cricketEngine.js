import {
  DEMO_MATCH_ID,
  MATCH_RULES,
  TEAMS,
  getPlayerById,
  getTeamById,
} from './matchData.js';

/**
 * Formats legal ball count as standard cricket overs notation (e.g. 0.0, 0.5, 1.0, 10.0).
 */
export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / MATCH_RULES.legalBallsPerOver);
  const remainingBalls = safeBalls % MATCH_RULES.legalBallsPerOver;
  return `${completedOvers}.${remainingBalls}`;
}

/**
 * Calculates run rate = (runs * 6) / legalBalls, explicitly handling zero legal balls.
 */
export function calculateRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) {
    return 0;
  }
  return Number(((runs * MATCH_RULES.legalBallsPerOver) / legalBalls).toFixed(2));
}

function getTeamsForInnings(cycle, inningsNumber) {
  const firstBattingIndex = (cycle - 1) % 2;
  const battingIndex = inningsNumber === 1 ? firstBattingIndex : 1 - firstBattingIndex;
  const bowlingIndex = 1 - battingIndex;
  return {
    battingTeam: TEAMS[battingIndex],
    bowlingTeam: TEAMS[bowlingIndex],
  };
}

function createEmptyBatterStat(playerId) {
  return {
    playerId,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
  };
}

function createInningsFields({ cycle, innings, inningsNumber, target = null }) {
  const { battingTeam, bowlingTeam } = getTeamsForInnings(cycle, inningsNumber);
  const strikerId = battingTeam.players[0].id;
  const nonStrikerId = battingTeam.players[1].id;

  return {
    innings,
    inningsNumber,
    battingTeamId: battingTeam.id,
    bowlingTeamId: bowlingTeam.id,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    freeHit: false,
    strikerId,
    nonStrikerId,
    nextBatterIndex: 2,
    overAttemptCount: 0,
    batterStats: {
      [strikerId]: createEmptyBatterStat(strikerId),
      [nonStrikerId]: createEmptyBatterStat(nonStrikerId),
    },
    overTotals: [],
  };
}

/**
 * Initializes the starting state for a match cycle.
 * Keeps `lastSeq` untouched across cycles so the global sequence never resets.
 */
export function createInitialMatchState({
  matchId = DEMO_MATCH_ID,
  cycle = 1,
  innings = 1,
  cycleStartSeq = 1,
  lastSeq = 0,
  lastResult = null,
} = {}) {
  return {
    matchId,
    isSimulation: true,
    format: MATCH_RULES.format,
    oversPerInnings: MATCH_RULES.oversPerInnings,
    cycle,
    cycleStartSeq,
    lastSeq,
    lastResult,
    ...createInningsFields({ cycle, innings, inningsNumber: 1, target: null }),
  };
}

/**
 * Builds the state for the next match cycle without resetting global `seq` or `innings`.
 */
export function createNextCycleState(completedState, lastResult = null) {
  return createInitialMatchState({
    matchId: completedState.matchId,
    cycle: completedState.cycle + 1,
    innings: completedState.innings + 1,
    cycleStartSeq: completedState.lastSeq + 1,
    lastSeq: completedState.lastSeq,
    lastResult: lastResult || completedState.lastResult || null,
  });
}

/**
 * Normalizes a delivery outcome into explicit scoring fields.
 * Supported outcome codes: '0', '1', '2', '3', '4', '6', 'W', 'WD', 'NB'.
 *
 * Simplified no-ball / free-hit rule:
 * - 'NB' adds 1 extra run plus optional batterRuns (default 0) and is not a legal ball.
 * - 'NB' grants a free hit on the next delivery.
 * - While on a free hit, 'W' does not dismiss the batter (run-outs are not modeled separately).
 * - The free-hit flag stays active after a wide or another no-ball, and clears on a legal ball.
 */
export function normalizeOutcome(outcomeInput, isFreeHit = false) {
  if (typeof outcomeInput === 'string') {
    return normalizeOutcome({ outcome: outcomeInput }, isFreeHit);
  }

  const code = String(outcomeInput?.outcome || '').toUpperCase();

  switch (code) {
    case '0':
    case '1':
    case '2':
    case '3':
    case '4':
    case '6': {
      const batterRuns = Number(code);
      return {
        outcome: code,
        runs: batterRuns,
        batterRuns,
        extraRuns: 0,
        isLegal: true,
        isWicket: false,
      };
    }
    case 'W': {
      return {
        outcome: 'W',
        runs: 0,
        batterRuns: 0,
        extraRuns: 0,
        isLegal: true,
        isWicket: !isFreeHit,
      };
    }
    case 'WD': {
      const extraRuns = outcomeInput?.extraRuns !== undefined ? Number(outcomeInput.extraRuns) : 1;
      if (!Number.isInteger(extraRuns) || extraRuns < 1) {
        throw new Error(`Invalid wide extraRuns: ${outcomeInput?.extraRuns}`);
      }
      return {
        outcome: 'WD',
        runs: extraRuns,
        batterRuns: 0,
        extraRuns,
        isLegal: false,
        isWicket: false,
      };
    }
    case 'NB': {
      const batterRuns = outcomeInput?.batterRuns !== undefined ? Number(outcomeInput.batterRuns) : 0;
      if (!Number.isInteger(batterRuns) || batterRuns < 0 || batterRuns > 6) {
        throw new Error(`Invalid no-ball batterRuns: ${outcomeInput?.batterRuns}`);
      }
      return {
        outcome: 'NB',
        runs: 1 + batterRuns,
        batterRuns,
        extraRuns: 1,
        isLegal: false,
        isWicket: false,
      };
    }
    default:
      throw new Error(`Unsupported delivery outcome: "${code}"`);
  }
}

/**
 * Generates a simulated T10 delivery outcome.
 * Kept separate from the pure reducer so tests can supply deterministic outcomes.
 */
export function generateDeliveryOutcome(state, randomFn = Math.random) {
  const roll = randomFn();
  if (roll < 0.24) return { outcome: '0' };
  if (roll < 0.50) return { outcome: '1' };
  if (roll < 0.62) return { outcome: '2' };
  if (roll < 0.65) return { outcome: '3' };
  if (roll < 0.80) return { outcome: '4' };
  if (roll < 0.88) return { outcome: '6' };
  if (roll < 0.94) return { outcome: 'W' };
  if (roll < 0.98) return { outcome: 'WD' };
  return { outcome: 'NB', batterRuns: randomFn() < 0.35 ? 1 : 0 };
}

function cloneBatterStats(batterStats) {
  const copy = {};
  for (const [playerId, stat] of Object.entries(batterStats)) {
    copy[playerId] = { ...stat };
  }
  return copy;
}

function computeMatchResult(state, innings2Runs, innings2Wickets) {
  const battingTeam = getTeamById(state.battingTeamId);
  const bowlingTeam = getTeamById(state.bowlingTeamId);

  if (innings2Runs >= state.target) {
    const wicketsRemaining = MATCH_RULES.maxWickets - innings2Wickets;
    return {
      resultType: 'win',
      winnerTeamId: battingTeam.id,
      summary: `${battingTeam.shortName} won by ${wicketsRemaining} ${wicketsRemaining === 1 ? 'wicket' : 'wickets'}`,
    };
  }

  if (innings2Runs === state.target - 1) {
    return {
      resultType: 'tie',
      winnerTeamId: null,
      summary: 'Match tied',
    };
  }

  const runsMargin = state.target - 1 - innings2Runs;
  return {
    resultType: 'win',
    winnerTeamId: bowlingTeam.id,
    summary: `${bowlingTeam.shortName} won by ${runsMargin} ${runsMargin === 1 ? 'run' : 'runs'}`,
  };
}

/**
 * Pure cricket state reducer.
 * Applies one delivery without mutating `state` and returns `{ nextState, delivery }`.
 */
export function applyDelivery(state, outcomeInput, timestamp = Date.now()) {
  const normalized = normalizeOutcome(outcomeInput, state.freeHit);
  const battingTeam = getTeamById(state.battingTeamId);
  if (!battingTeam) {
    throw new Error(`Unknown batting team ID: "${state.battingTeamId}"`);
  }

  const seq = state.lastSeq + 1;
  const over = Math.floor(state.legalBalls / MATCH_RULES.legalBallsPerOver) + 1;
  const attemptInOver = state.overAttemptCount + 1;
  const isFreeHitDelivery = state.freeHit;

  const nextRuns = state.runs + normalized.runs;
  const nextExtras = state.extras + normalized.extraRuns;
  const nextWickets = state.wickets + (normalized.isWicket ? 1 : 0);
  const nextLegalBalls = state.legalBalls + (normalized.isLegal ? 1 : 0);

  // Update striker stats immutably. Wides do not count as balls faced.
  const nextBatterStats = cloneBatterStats(state.batterStats);
  if (!nextBatterStats[state.strikerId]) {
    nextBatterStats[state.strikerId] = createEmptyBatterStat(state.strikerId);
  }
  const strikerStat = nextBatterStats[state.strikerId];
  strikerStat.runs += normalized.batterRuns;
  if (normalized.outcome !== 'WD') {
    strikerStat.balls += 1;
  }
  if (normalized.batterRuns === 4) {
    strikerStat.fours += 1;
  }
  if (normalized.batterRuns === 6) {
    strikerStat.sixes += 1;
  }
  if (normalized.isWicket) {
    strikerStat.out = true;
  }

  // Update running over totals.
  const nextOverTotals = state.overTotals.map((entry) => ({ ...entry }));
  let currentOverSummary = nextOverTotals[nextOverTotals.length - 1];
  if (!currentOverSummary || currentOverSummary.over !== over) {
    currentOverSummary = {
      over,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      completed: false,
    };
    nextOverTotals.push(currentOverSummary);
  }
  currentOverSummary.runs += normalized.runs;
  if (normalized.isWicket) {
    currentOverSummary.wickets += 1;
  }
  if (normalized.isLegal) {
    currentOverSummary.legalBalls += 1;
  }

  const overCompleted =
    normalized.isLegal && nextLegalBalls % MATCH_RULES.legalBallsPerOver === 0;
  if (overCompleted) {
    currentOverSummary.completed = true;
  }

  // Determine innings and match completion.
  const allOut = nextWickets >= MATCH_RULES.maxWickets;
  const oversDone = nextLegalBalls >= MATCH_RULES.ballsPerInnings;
  const chaseSucceeded = state.inningsNumber === 2 && state.target !== null && nextRuns >= state.target;
  const inningsCompleted = allOut || oversDone || chaseSucceeded;
  const matchCompleted = inningsCompleted && state.inningsNumber === 2;

  // Determine striker / non-striker after this delivery.
  let nextStrikerId = state.strikerId;
  let nextNonStrikerId = state.nonStrikerId;
  let nextBatterIndex = state.nextBatterIndex;

  if (normalized.isWicket && !allOut && nextBatterIndex < battingTeam.players.length) {
    nextStrikerId = battingTeam.players[nextBatterIndex].id;
    nextBatterIndex += 1;
    nextBatterStats[nextStrikerId] = createEmptyBatterStat(nextStrikerId);
  }

  if (normalized.batterRuns % 2 === 1) {
    [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
  }

  if (overCompleted) {
    [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
  }

  // Free hit is earned on a no-ball and clears on the next legal ball.
  const nextFreeHit =
    normalized.outcome === 'NB' ? true : normalized.isLegal ? false : state.freeHit;

  const delivery = {
    matchId: state.matchId,
    seq,
    cycle: state.cycle,
    innings: state.innings,
    inningsNumber: state.inningsNumber,
    cycleStartSeq: state.cycleStartSeq,
    over,
    attemptInOver,
    strikerId: state.strikerId,
    nonStrikerId: state.nonStrikerId,
    outcome: normalized.outcome,
    runs: normalized.runs,
    batterRuns: normalized.batterRuns,
    extraRuns: normalized.extraRuns,
    isLegal: normalized.isLegal,
    isWicket: normalized.isWicket,
    freeHit: isFreeHitDelivery,
    teamRuns: nextRuns,
    teamWickets: nextWickets,
    legalBalls: nextLegalBalls,
    overCompleted,
    inningsCompleted,
    matchCompleted,
    target: state.target,
    timestamp,
  };

  let nextState;
  if (matchCompleted) {
    const result = computeMatchResult(state, nextRuns, nextWickets);
    nextState = createNextCycleState(
      { ...state, lastSeq: seq },
      {
        cycle: state.cycle,
        innings: state.innings,
        ...result,
      }
    );
  } else if (inningsCompleted) {
    nextState = {
      ...state,
      lastSeq: seq,
      ...createInningsFields({
        cycle: state.cycle,
        innings: state.innings + 1,
        inningsNumber: 2,
        target: nextRuns + 1,
      }),
    };
  } else {
    nextState = {
      ...state,
      lastSeq: seq,
      runs: nextRuns,
      wickets: nextWickets,
      legalBalls: nextLegalBalls,
      extras: nextExtras,
      freeHit: nextFreeHit,
      strikerId: nextStrikerId,
      nonStrikerId: nextNonStrikerId,
      nextBatterIndex,
      overAttemptCount: overCompleted ? 0 : attemptInOver,
      batterStats: nextBatterStats,
      overTotals: nextOverTotals,
    };
  }

  return { nextState, delivery };
}

/**
 * Reconstructs match state from the persisted deliveries of a single cycle.
 * If the cycle is complete, initializes the next cycle without resetting `seq`.
 */
export function reconstructCycleState(deliveries, options = {}) {
  const matchId = options.matchId || DEMO_MATCH_ID;

  if (!Array.isArray(deliveries) || deliveries.length === 0) {
    return createInitialMatchState({
      matchId,
      cycle: options.cycle || 1,
      innings: options.innings || 1,
      cycleStartSeq: options.cycleStartSeq || 1,
      lastSeq: options.lastSeq || 0,
      lastResult: options.lastResult || null,
    });
  }

  const ordered = [...deliveries].sort((a, b) => a.seq - b.seq);
  const first = ordered[0];

  let state = createInitialMatchState({
    matchId: first.matchId || matchId,
    cycle: first.cycle,
    innings: first.innings,
    cycleStartSeq: first.cycleStartSeq,
    lastSeq: first.seq - 1,
  });

  for (const delivery of ordered) {
    const outcomeInput =
      delivery.outcome === 'WD'
        ? { outcome: 'WD', extraRuns: delivery.extraRuns }
        : delivery.outcome === 'NB'
          ? { outcome: 'NB', batterRuns: delivery.batterRuns }
          : { outcome: delivery.outcome };

    const { nextState } = applyDelivery(state, outcomeInput, delivery.timestamp);
    state = nextState;
  }

  return state;
}

/**
 * Formats a delivery into the public JSON shape used by REST replay
 * and reserved for future WebSocket `ball` messages.
 */
export function toPublicDelivery(delivery) {
  const striker = getPlayerById(delivery.strikerId);
  const nonStriker = getPlayerById(delivery.nonStrikerId);

  return {
    matchId: delivery.matchId,
    seq: delivery.seq,
    cycle: delivery.cycle,
    innings: delivery.innings,
    inningsNumber: delivery.inningsNumber,
    cycleStartSeq: delivery.cycleStartSeq,
    over: delivery.over,
    attemptInOver: delivery.attemptInOver,
    isFirstAttemptInOver: delivery.attemptInOver === 1,
    outcome: delivery.outcome,
    runs: delivery.runs,
    batterRuns: delivery.batterRuns,
    extraRuns: delivery.extraRuns,
    isLegal: delivery.isLegal,
    isWicket: delivery.isWicket,
    freeHit: delivery.freeHit,
    striker: striker
      ? { id: striker.id, name: striker.name, shortName: striker.shortName }
      : { id: delivery.strikerId, name: delivery.strikerId, shortName: delivery.strikerId },
    nonStriker: nonStriker
      ? { id: nonStriker.id, name: nonStriker.name, shortName: nonStriker.shortName }
      : { id: delivery.nonStrikerId, name: delivery.nonStrikerId, shortName: delivery.nonStrikerId },
    score: {
      runs: delivery.teamRuns,
      wickets: delivery.teamWickets,
      legalBalls: delivery.legalBalls,
      overs: formatOvers(delivery.legalBalls),
      runRate: calculateRunRate(delivery.teamRuns, delivery.legalBalls),
      target: delivery.target,
    },
    overCompleted: delivery.overCompleted,
    inningsCompleted: delivery.inningsCompleted,
    matchCompleted: delivery.matchCompleted,
    timestamp: delivery.timestamp,
  };
}

/**
 * Formats the committed match state into the public JSON shape returned by GET /api/matches.
 */
export function toPublicMatchState(state) {
  const battingTeam = getTeamById(state.battingTeamId);
  const bowlingTeam = getTeamById(state.bowlingTeamId);
  const striker = getPlayerById(state.strikerId);
  const nonStriker = getPlayerById(state.nonStrikerId);

  const batters = Object.values(state.batterStats).map((stat) => {
    const player = getPlayerById(stat.playerId);
    return {
      id: stat.playerId,
      name: player ? player.name : stat.playerId,
      shortName: player ? player.shortName : stat.playerId,
      runs: stat.runs,
      balls: stat.balls,
      fours: stat.fours,
      sixes: stat.sixes,
      out: stat.out,
      onStrike: stat.playerId === state.strikerId,
    };
  });

  return {
    id: state.matchId,
    matchId: state.matchId,
    isSimulation: true,
    format: state.format,
    oversPerInnings: state.oversPerInnings,
    cycle: state.cycle,
    cycleStartSeq: state.cycleStartSeq,
    innings: state.innings,
    inningsNumber: state.inningsNumber,
    lastSeq: state.lastSeq,
    currentOver: Math.floor(state.legalBalls / MATCH_RULES.legalBallsPerOver) + 1,
    overAttemptCount: state.overAttemptCount,
    freeHit: state.freeHit,
    teams: TEAMS.map((team) => ({
      id: team.id,
      name: team.name,
      shortName: team.shortName,
      playerCount: team.players.length,
    })),
    battingTeam: battingTeam
      ? { id: battingTeam.id, name: battingTeam.name, shortName: battingTeam.shortName }
      : null,
    bowlingTeam: bowlingTeam
      ? { id: bowlingTeam.id, name: bowlingTeam.name, shortName: bowlingTeam.shortName }
      : null,
    scoreboard: {
      runs: state.runs,
      wickets: state.wickets,
      extras: state.extras,
      legalBalls: state.legalBalls,
      overs: formatOvers(state.legalBalls),
      runRate: calculateRunRate(state.runs, state.legalBalls),
      target: state.target,
    },
    striker: striker
      ? { id: striker.id, name: striker.name, shortName: striker.shortName }
      : null,
    nonStriker: nonStriker
      ? { id: nonStriker.id, name: nonStriker.name, shortName: nonStriker.shortName }
      : null,
    batters,
    overTotals: state.overTotals.map((entry) => ({ ...entry })),
    lastResult: state.lastResult ? { ...state.lastResult } : null,
  };
}
