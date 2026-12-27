// The model editorially selects a headline and three distinct, verified facts.
// It cannot insert new numbers or unrecorded descriptions. No calls on GET or ticks.
const MATCH = 'demo';
const DAY = 86400000;
const error = (status, message) => Object.assign(new Error(message), { status });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function inningsFacts(rows, boundary, teams) {
  const balls = rows.filter(b => b.innings === boundary.innings);
  const first = balls[0], last = balls.at(-1);
  if (!first || first.over !== 1 || first.attemptInOver !== 1 || !last?.inningsCompleted ||
      last.seq !== boundary.seq || balls.some((b,i) => b.seq !== first.seq + i)) {
    throw error(503, 'Completed innings history is incomplete.');
  }
  // For first innings verify cycle start; second innings follows the preceding completed first innings.
  if (boundary.inningsNumber === 1 ? first.seq !== boundary.cycleStartSeq :
    !rows.some(b => b.seq === first.seq - 1 && b.inningsNumber === 1 && b.inningsCompleted)) {
    throw error(503, 'Completed innings start is missing.');
  }
  const score = last.score;
  const players = new Map(), overs = new Map();
  let extras = 0, fours = 0, sixes = 0, dots = 0;
  for (const b of balls) {
    const p = players.get(b.striker.id) || { name: b.striker.name, runs: 0, balls: 0 };
    p.runs += b.batterRuns; p.balls += Number(b.outcome !== 'WD'); players.set(b.striker.id,p);
    overs.set(b.over, (overs.get(b.over) || 0) + b.runs);
    extras += b.extraRuns; fours += Number(b.batterRuns === 4); sixes += Number(b.batterRuns === 6);
    dots += Number(b.isLegal && b.runs === 0);
  }
  const high = Math.max(...[...players.values()].map(p => p.runs));
  const leaders = [...players.values()].filter(p => p.runs === high);
  const best = Math.max(...overs.values());
  const bestOvers = [...overs].filter(([,n]) => n === best).map(([n]) => n);
  const index = (boundary.cycle - 1 + boundary.inningsNumber - 1) % 2;
  const team = teams[index]?.name?.replace(' (Simulated)', '') || `Innings ${boundary.inningsNumber}`;
  const final = `${team} finished on ${score.runs}/${score.wickets} after ${score.overs} overs.`;
  const candidates = [
    { id: 'batting', text: `${leaders.map(p => `${p.name} (${p.runs} from ${p.balls} balls)`).join(', ')} ${leaders.length === 1 ? 'led' : 'jointly led'} the innings scoring.` },
    { id: 'boundaries', text: `The innings included ${plural(fours,'four')} and ${sixes} ${sixes === 1 ? 'six' : 'sixes'}.` },
    { id: 'best_over', text: `${bestOvers.length === 1 ? 'Over' : 'Overs'} ${bestOvers.join(', ')} ${bestOvers.length === 1 ? 'was' : 'were'} most productive at ${plural(best,'run')}${bestOvers.length > 1 ? ' each' : ''}.` },
    { id: 'extras', text: `Extras contributed ${plural(extras,'run')} to the total.` },
    { id: 'dot_balls', text: `${plural(dots,'legal dot ball')} recorded.` },
    { id: 'run_rate', text: `The innings run rate was ${Number(score.runRate).toFixed(2)} runs per over.` },
  ];
  if (boundary.inningsNumber === 1) candidates.push({ id: 'target', text: `The chasing side needs ${score.runs + 1} runs to win.` });
  else if (Number.isInteger(score.target)) candidates.push({ id: 'chase', text: score.runs >= score.target ? `The chase reached its target of ${score.target}.` : score.runs === score.target - 1 ? 'The match ended tied.' : `The chase finished ${score.target - score.runs} runs short of the target.` });
  const leads = [final, `${team} posted ${score.runs}/${score.wickets} in ${score.overs} overs.`, `Final innings score: ${team} ${score.runs}/${score.wickets} (${score.overs} overs).`];
  return { matchId: MATCH, innings: boundary.innings, inningsNumber: boundary.inningsNumber, cycle: boundary.cycle, asOfSeq: boundary.seq, team, score, candidates, leads };
}

export function validateSelection(value, facts) {
  if (!value || !facts.leads.includes(value.lead) || !Array.isArray(value.highlightIds) || value.highlightIds.length !== 3 || new Set(value.highlightIds).size !== 3 ||
      value.highlightIds.some(id => !facts.candidates.some(c => c.id === id))) return null;
  return { lead: value.lead, highlightIds: [...value.highlightIds] };
}
function present(facts, record) {
  const selection = validateSelection(record, facts);
  const chosen = selection || { lead: facts.leads[0], highlightIds: ['batting','boundaries','best_over'] };
  return { matchId: facts.matchId, innings: facts.innings, inningsNumber: facts.inningsNumber, cycle: facts.cycle, asOfSeq: facts.asOfSeq,
    team: facts.team, score: facts.score, summary: chosen.lead, highlights: chosen.highlightIds.map(id => facts.candidates.find(c => c.id === id).text),
    source: selection && record.provider ? record.provider : 'facts', model: selection ? record.model : null };
}

export function createSummaryService({ Summary, ai, simulator, repository, publicBall, broadcast = () => {}, now = Date.now, dailyLimit = 40 }) {
  let entry = null, loading = null, generating = null;
  let lastAttempt = -Infinity;
  const attempts = [];
  async function getEntry() {
    if (!simulator.isReady()) throw error(503, 'Match data is not ready.');
    const snapshot = simulator.getState();
    const expected = snapshot.innings - 1;
    if (expected < 1) return null;
    if (entry?.facts.innings === expected) return entry;
    if (loading) { await loading; return getEntry(); }
    loading = (async () => {
      const boundary = await repository.findLatestCompleted(MATCH, snapshot.lastSeq);
      if (!boundary || boundary.innings !== expected) throw error(503, 'Latest completed innings is not available.');
      const rows = (await repository.findByCycle(MATCH, boundary.cycle, boundary.cycleStartSeq, boundary.seq)).map(publicBall);
      if (rows.length !== boundary.seq - boundary.cycleStartSeq + 1 || rows.some((b,i) => b.seq !== boundary.cycleStartSeq + i)) throw error(503, 'Completed innings history is incomplete.');
      const facts = inningsFacts(rows, publicBall(boundary), snapshot.teams);
      const id = `${MATCH}:${facts.innings}`;
      const record = await Summary.findById(id).lean();
      entry = { facts, id, record: record?.asOfSeq === facts.asOfSeq ? record : null };
      return entry;
    })();
    try { return await loading; } finally { loading = null; }
  }
  async function latest() {
    const item = await getEntry();
    return { summary: item ? present(item.facts, item.record) : null };
  }
  async function generate(input) {
    const item = await getEntry();
    if (!item || input?.innings !== item.facts.innings) throw error(409, 'The completed innings changed. Refresh and try again.');
    if (item.record && validateSelection(item.record, item.facts)) return { summary: present(item.facts,item.record) };
    if (generating) {
      if (generating.id !== item.id) throw error(429, 'An innings summary is already being generated. Try again shortly.');
      return generating.promise;
    }
    const time = now();
    while (attempts.length && attempts[0] <= time - DAY) attempts.shift();
    if (time - lastAttempt < 30000 || attempts.length >= dailyLimit) throw error(429, 'AI summary budget is cooling down. Verified highlights remain available.');
    lastAttempt = time; attempts.push(time);
    const promise = (async () => {
      try {
        // Durable cap on successful generations across restarts; failed attempts are process-local.
        if (await Summary.countDocuments({ createdAt: { $gte: new Date(time - DAY) } }) >= dailyLimit) throw error(429, 'Daily AI summary budget reached. Verified highlights remain available.');
        const result = await ai.generate('You are a cricket highlights editor. Choose one supplied lead verbatim and exactly three distinct candidate IDs that best summarize the completed innings. Never add facts. Return only JSON {"lead":"one supplied lead","highlightIds":["id1","id2","id3"]}.', { leads: item.facts.leads, candidates: item.facts.candidates }, { maxTokens: 512 });
        const selection = validateSelection(result.value, item.facts);
        if (!selection) throw error(503, 'AI summary did not pass fact validation.');
        const record = { ...selection, matchId: MATCH, innings: item.facts.innings, asOfSeq: item.facts.asOfSeq, provider: result.provider, model: result.model, createdAt: new Date(time) };
        await Summary.updateOne({ _id: item.id }, { $set: record }, { upsert: true });
        item.record = record;
        const summary = present(item.facts, record);
        broadcast(MATCH, { type: 'innings_summary', summary });
        return { summary };
      } catch (err) { if (err.status) throw err; throw error(503, 'AI summary temporarily unavailable. Verified highlights remain available.'); }
    })();
    generating = { id: item.id, promise };
    try { return await promise; } finally { generating = null; }
  }
  return { latest, generate, stop: async () => { if (generating) await generating.promise.catch(() => {}); } };
}
