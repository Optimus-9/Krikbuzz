// Server-only, dependency-free LLM transport. No credentials or prompts in logs.
export class AIUnavailable extends Error {
  constructor(message = 'AI service temporarily unavailable.') { super(message); this.name = 'AIUnavailable'; }
}
export class AIContentBlocked extends Error {
  constructor() { super('AI safety filter blocked the input.'); this.name = 'AIContentBlocked'; }
}
function integer(value, fallback, min, max) {
  const n = Number(value);
  return value && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
export function parseAIJSON(text) {
  if (typeof text !== 'string' || text.length > 40000) throw new AIUnavailable('Invalid AI response.');
  const cleaned = text.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```$/, '').trim();
  const value = JSON.parse(cleaned);
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new AIUnavailable('Invalid AI response.');
  return value;
}
export function createAIProvider({ env = process.env, fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const geminiKey = (env.GEMINI_API_KEY || '').trim();
  const asiKey = (env.ASI_API_KEY || env.ASI_ONE_API_KEY || '').trim();
  const geminiModel = (env.GEMINI_MODEL || 'gemini-3.1-flash-lite').replace(/^models\//, '');
  const asiModel = env.ASI_MODEL || 'asi1-mini';
  const allowASI = env.AI_ALLOW_ASI === 'true'; // explicit opt-in: ASI can charge
  const providers = [];
  if (geminiKey && /^[a-zA-Z0-9._-]+$/.test(geminiModel)) providers.push({ name: 'gemini', model: geminiModel, key: geminiKey });
  if (allowASI && asiKey) providers.push({ name: 'asi', model: asiModel, key: asiKey });
  if (env.AI_PRIMARY === 'asi') providers.sort((a, b) => Number(b.name === 'asi') - Number(a.name === 'asi'));
  const rpm = integer(env.AI_REQUESTS_PER_MINUTE, 12, 1, 120);
  const daily = integer(env.AI_DAILY_REQUEST_LIMIT, 350, 1, 10000);
  const timeout = integer(env.AI_TIMEOUT_MS, 15000, 2000, 60000);
  const calls = []; // bounded, per process (not a billing guarantee)
  const cooldown = new Map();
  let active = 0;
  function reserve() {
    const time = now();
    while (calls.length && calls[0] <= time - 86400000) calls.shift();
    const minuteCount = calls.filter(ts => ts > time - 60000).length;
    if (calls.length >= daily || minuteCount >= rpm || active >= 4) return false;
    calls.push(time); active++; return true;
  }
  async function generate(system, input, { maxTokens = 768 } = {}) {
    for (const provider of providers) {
      if ((cooldown.get(provider.name) || 0) > now() || !reserve()) continue;
      try {
        let url, headers, body;
        if (provider.name === 'gemini') {
          url = `https://generativelanguage.googleapis.com/v1beta/models/${provider.model}:generateContent`;
          headers = { 'Content-Type': 'application/json', 'x-goog-api-key': provider.key };
          body = { systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: maxTokens,
              ...(provider.model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } } : {}) } };
        } else {
          url = 'https://api.asi1.ai/v1/chat/completions';
          headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.key}` };
          body = { model: provider.model, messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(input) }],
            stream: false, max_tokens: maxTokens, response_format: { type: 'json_object' },
            ...(provider.model === 'asi1-mini' ? { enable_thinking: false, temperature: 0.2 } : {}) };
        }
        const response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
        if (!response.ok) {
          cooldown.set(provider.name, now() + ([400,401,402,403,404].includes(response.status) ? 300000 : response.status === 429 ? 60000 : 10000));
          logger.warn?.(`[ai] ${provider.name} HTTP ${response.status}; backing off.`);
          continue;
        }
        const payload = await response.json();
        const candidate = payload.candidates?.[0];
        const finish = provider.name === 'gemini' ? candidate?.finishReason : payload.choices?.[0]?.finish_reason;
        if (payload.promptFeedback?.blockReason || ['SAFETY','BLOCKLIST','PROHIBITED_CONTENT','SPII','content_filter'].includes(finish)) throw new AIContentBlocked();
        const text = provider.name === 'gemini' ? candidate?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') : payload.choices?.[0]?.message?.content;
        const value = parseAIJSON(text);
        return { value, provider: provider.name, model: provider.model };
      } catch (err) {
        if (err instanceof AIContentBlocked) throw err; // never bypass a provider safety refusal
        cooldown.set(provider.name, now() + 10000);
        logger.warn?.(`[ai] ${provider.name} response unavailable or invalid.`);
      } finally { active--; }
    }
    throw new AIUnavailable();
  }
  return { generate, configured: providers.map(p => ({ provider: p.name, model: p.model })) };
}
