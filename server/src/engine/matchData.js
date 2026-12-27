/**
 * Static team and player definitions for the simulated demo match.
 * Kept separate from the append-only delivery log so player names
 * are not duplicated in every MongoDB document.
 */

export const DEMO_MATCH_ID = 'demo';

export const MATCH_RULES = Object.freeze({
  format: 'T10',
  oversPerInnings: 10,
  legalBallsPerOver: 6,
  ballsPerInnings: 60,
  maxWickets: 10,
});

function createPlayers(prefix, names) {
  return Object.freeze(
    names.map((name, index) =>
      Object.freeze({
        id: `${prefix}_p${index + 1}`,
        name,
        shortName: name.split(' ').pop(),
      })
    )
  );
}

export const TEAMS = Object.freeze([
  Object.freeze({
    id: 'EMERALD',
    name: 'Emerald XI (Simulated)',
    shortName: 'EMR',
    players: createPlayers('t1', [
      'Aarav Sen',
      'Rohan Das',
      'Kabir Nair',
      'Vikram Rao',
      'Dev Kulkarni',
      'Neel Joshi',
      'Arjun Verma',
      'Karan Mehta',
      'Siddharth Roy',
      'Ishaan Gill',
      'Pranav Iyer',
    ]),
  }),
  Object.freeze({
    id: 'LIME',
    name: 'Lime Strikers (Simulated)',
    shortName: 'LIM',
    players: createPlayers('t2', [
      'Vivaan Kapoor',
      'Ansh Sharma',
      'Dhruv Patel',
      'Tanay Ghosh',
      'Yash Malhotra',
      'Reyansh Bhat',
      'Mihir Jain',
      'Samar Sethi',
      'Aditya Menon',
      'Kunal Tiwari',
      'Harsh Kulkarni',
    ]),
  }),
]);

export const TEAMS_BY_ID = Object.freeze(
  Object.fromEntries(TEAMS.map((team) => [team.id, team]))
);

export const PLAYERS_BY_ID = Object.freeze(
  Object.fromEntries(
    TEAMS.flatMap((team) =>
      team.players.map((player) => [player.id, Object.freeze({ ...player, teamId: team.id })])
    )
  )
);

export function getTeamById(teamId) {
  return TEAMS_BY_ID[teamId] || null;
}

export function getPlayerById(playerId) {
  return PLAYERS_BY_ID[playerId] || null;
}

export function isKnownMatchId(matchId) {
  return matchId === DEMO_MATCH_ID;
}
