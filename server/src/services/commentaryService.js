// Constrained generation: the model composes/selects safe wording for observed
// outcome classes. Player names, numbers and completion facts are interpolated
// from each persisted delivery. Cache identical semantic inputs across matches.
// No unverified model prose is ever displayed as cricket fact.
const VERSION = 'v1:';
const WORDING = {
  dot: ['Dot ball! {batter} adds no runs.', '{batter} faces a dot ball.', 'No run for {batter} on that delivery.', '{batter} gets no runs this time.'],
  single: ['A single for {batter}.', '{batter} adds one run.', 'One run to {batter}.', 'The total moves up by one through {batter}.'],
  two: ['Two runs for {batter}.', '{batter} adds a couple of runs.', 'A couple for {batter}!', '{batter} collects two runs.'],
  three: ['Three runs for {batter}.', '{batter} adds three to the total.', 'A three for {batter}!', 'Three more through {batter}.'],
  four: ['Four! {batter} adds a boundary.', 'A boundary for {batter}!', '{batter} collects four runs.', 'Four more through {batter}.'],
  six: ['Six! {batter} adds a maximum.', 'A maximum for {batter}!', '{batter} collects six runs.', 'Six more through {batter}.'],
  wicket: ['Wicket! {batter} is out.', '{batter} is dismissed.', 'A wicket falls: {batter} is out.', '{batter} loses their wicket.'],
  protected: ['No dismissal on the free hit for {batter}.', '{batter} survives the free-hit delivery without scoring.', 'No wicket and no run on the free hit for {batter}.'],
  wide: ['Wide! {extras} added in extras.', 'A wide delivery adds {extras}.', 'The batting side gains {extras} from a wide.', '{extras} from the wide.'],
  noBall: ['No-ball! One extra run.', 'A no-ball adds one extra run.', 'One extra from the no-ball.', 'The batting side gains one run from a no-ball.'],
  noBallBat: ['No-ball! {batter} adds {batRuns} plus one extra.', '{batter} scores {batRuns} off a no-ball, with one extra.', 'A no-ball brings {batRuns} for {batter} and one extra.'],
};
// The model can also compose new lines from independent grammar fragments,
// rather than only copying the example sentences. The validator accepts the
// finite cross-product; every possible phrase states exactly the event fact.
const RUN_VERBS = ['adds', 'scores', 'collects', 'registers', 'picks up'];
const RUN_OBJECTS = { dot: ['no runs', 'zero runs'], single: ['one run', 'a single'], two: ['two runs', 'a couple of runs'], three: ['three runs'], four: ['four runs', 'a boundary'], six: ['six runs', 'a maximum'] };
function grammarFor(key) {
  const tails = ['', ' on that delivery', ' this time'];
  if (RUN_OBJECTS[key]) return { subjects: ['{batter}'], verbs: RUN_VERBS, objects: RUN_OBJECTS[key], tails };
  if (key === 'wicket') return { subjects: ['{batter}'], verbs: ['is'], objects: ['out', 'dismissed'], tails };
  if (key === 'protected') return { subjects: ['{batter}'], verbs: ['survives', 'is not dismissed on'], objects: ['the free hit'], tails: [''] };
  if (key === 'wide') return { subjects: ['The wide', 'A wide delivery'], verbs: ['adds', 'contributes'], objects: ['{extras} in extras', '{extras} to the total'], tails: [''] };
  if (key === 'noBall') return { subjects: ['The no-ball', 'A no-ball'], verbs: ['adds', 'contributes'], objects: ['one extra run', 'one run in extras'], tails: [''] };
  if (key === 'noBallBat') return { subjects: ['{batter}'], verbs: ['scores', 'collects'], objects: ['{batRuns} off the no-ball plus one extra', '{batRuns} from the no-ball with one extra run'], tails: [''] };
  return null;
}
function allowedLine(key, line) {
  if (WORDING[key].includes(line)) return true;
  const g = grammarFor(key);
  return Boolean(g && g.subjects.some(subject => g.verbs.some(verb => g.objects.some(object => g.tails.some(tail => `${subject} ${verb} ${object}${tail}.` === line)))));
}
const facts = {
  dot: 'Legal delivery, zero runs, no wicket.', single: 'Legal delivery, one batter run.', two: 'Legal delivery, two batter runs.',
  three: 'Legal delivery, three batter runs.', four: 'Legal delivery, four batter runs, boundary in this simulator.',
  six: 'Legal delivery, six batter runs, maximum.', wicket: 'Batter dismissed, legal delivery, zero runs.',
  protected: 'Free-hit delivery; a simulated wicket attempt does not dismiss batter, zero runs.',
  wide: 'Wide, only extras, no legal ball counted.', noBall: 'No-ball, one extra, no batter runs, no legal ball counted.',
  noBallBat: 'No-ball, one extra plus batter runs, no legal ball counted.',
};
export function commentaryClass(ball) {
  if (ball.isWicket) return 'wicket';
  if (ball.outcome === 'W' && ball.freeHit) return 'protected';
  if (ball.outcome === 'WD') return 'wide';
  if (ball.outcome === 'NB') return ball.batterRuns ? 'noBallBat' : 'noBall';
  return ({ '0': 'dot', '1': 'single', '2': 'two', '3': 'three', '4': 'four', '6': 'six' })[ball.outcome] || null;
}
export function validateCommentaryLines(key, lines) {
  if (!Object.hasOwn(WORDING, key) || !Array.isArray(lines)) return [];
  return [...new Set(lines.filter(line => typeof line === 'string' && allowedLine(key, line)))].slice(0, 3);
}
export function renderCommentary(ball, template) {
  const key = commentaryClass(ball);
  const lines = validateCommentaryLines(key, template?.lines);
  if (!lines.length || !ball.striker || !ball.score) return null;
  const plural = n => `${n} ${n === 1 ? 'run' : 'runs'}`;
  const line = lines[ball.seq % lines.length]
    .replaceAll('{batter}', ball.striker.name)
    .replaceAll('{extras}', plural(ball.extraRuns))
    .replaceAll('{batRuns}', plural(ball.batterRuns));
  const context = [ball.freeHit && key !== 'protected' ? 'Free hit' : '', ball.inningsCompleted ? 'Innings complete' : ball.overCompleted ? 'Over complete' : '', ball.outcome === 'NB' && !ball.inningsCompleted ? 'Free hit next' : ''].filter(Boolean);
  return { text: `${line} ${ball.score.runs}/${ball.score.wickets}${context.length ? ` - ${context.join(', ')}` : ''}.`, provider: template.provider, model: template.model, source: 'ai-constrained-cache' };
}
const PROMPT = `You are a cricket commentary writer using a tightly constrained vocabulary. Input contains observed ball fact classes, safe example lines and an allowed grammar for each class. Compose 2 or 3 distinct one-line templates using the grammar: choose one subject, one verb, one object, then a tail (including its leading space if nonempty), and add a period. Separate subject, verb and object with exactly one space. You may also use an example line verbatim. Preserve placeholders and use only the grammar for the matching class. Do not substitute placeholders, add details, or invent facts. Return ONLY JSON {"lines":{"className":["composed line", "composed line"]}}. Include every supplied class key.`;
export function createCommentaryService({ Template, ai, simulator, repository, publicBall, broadcast = () => {}, logger = console, batchDelayMs = 1200 }) {
  const cache = new Map();
  const pending = new Map(); // max 11 known classes, never unbounded per-ball queue
  let timer = null, inFlight = null, unsubscribe = null, running = false, failures = 0;
  function decorate(ball) {
    const key = commentaryClass(ball);
    const annotation = renderCommentary(ball, cache.get(key));
    if (!annotation) observe(ball);
    return annotation ? { ...ball, commentary: annotation } : ball;
  }
  function schedule(delay = batchDelayMs) {
    if (!running || timer || inFlight || !pending.size) return;
    timer = setTimeout(() => { timer = null; void pump(); }, delay);
    timer.unref?.();
  }
  function observe(ball) {
    const key = commentaryClass(ball);
    if (key && !cache.has(key) && !pending.has(key)) {
      pending.set(key, { key, facts: facts[key], observed: { outcome: ball.outcome, runs: ball.runs, batterRuns: ball.batterRuns, extraRuns: ball.extraRuns, isLegal: ball.isLegal, isWicket: ball.isWicket }, examples: WORDING[key], grammar: grammarFor(key) });
    }
    schedule();
  }
  async function pump() {
    if (!running || inFlight || !pending.size) return;
    const batch = [...pending.values()].slice(0, 6);
    inFlight = (async () => {
      const result = await ai.generate(PROMPT, { deliveries: batch }, { maxTokens: 2048 });
      let written = 0;
      for (const { key } of batch) {
        const lines = validateCommentaryLines(key, result.value?.lines?.[key]);
        if (!lines.length) continue;
        const record = { lines, provider: result.provider, model: result.model };
        // Only mark ready after durable cache write. A restart can reuse it.
        await Template.updateOne({ _id: VERSION + key }, { $set: { ...record, createdAt: new Date() } }, { upsert: true });
        // In single-instance deployment the just-written record is authoritative.
        cache.set(key, record); pending.delete(key); written++;
      }
      if (!written) throw new Error('No valid commentary templates');
      failures = 0;
      logger.log?.(`[ai] ${written} commentary classes ready (${result.provider}/${result.model}).`);
      broadcast('demo', { type: 'commentary_ready' });
    })();
    try { await inFlight; }
    catch { failures++; logger.warn?.('[ai] Commentary pending; will retry without delaying scores.'); }
    finally { inFlight = null; schedule(failures ? Math.min(60000, 3000 * 2 ** Math.min(failures, 5)) : batchDelayMs); }
  }
  async function start() {
    if (running) return;
    running = true;
    try {
      const records = await Template.find({ _id: { $regex: '^v1:' } }).lean();
      for (const record of records) {
        const key = record._id.slice(VERSION.length);
        const lines = validateCommentaryLines(key, record.lines);
        if (lines.length && record.provider && record.model) { cache.set(key, { ...record, lines }); pending.delete(key); }
      }
      // Warm from actual recent stored deliveries, including outcomes missed before startup.
      const head = simulator.getState().lastSeq;
      if (head > 0) for (const ball of await repository.findRange('demo', Math.max(0, head - 160), head, 160)) observe(publicBall(ball));
    } catch { logger.warn?.('[ai] Cache warmup unavailable; live scoring continues.'); }
    unsubscribe = simulator.onDelivery(observe);
    schedule();
  }
  async function recent(since = 0) {
    const head = simulator.getState().lastSeq;
    if (since >= head) return { entries: [], through: head };
    const balls = await repository.findRange('demo', Math.max(since, head - 160), head, 160);
    const entries = [];
    for (const raw of balls) {
      const ball = publicBall(raw); observe(ball);
      const commentary = renderCommentary(ball, cache.get(commentaryClass(ball)));
      if (commentary) entries.push({ seq: ball.seq, ...commentary });
    }
    return { entries, through: head };
  }
  async function stop() {
    running = false; clearTimeout(timer); timer = null; unsubscribe?.(); unsubscribe = null;
    if (inFlight) await inFlight.catch(() => {});
  }
  return { decorate, observe, recent, start, stop, status: () => ({ cachedClasses: cache.size, pendingClasses: pending.size }) };
}
