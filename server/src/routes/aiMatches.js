import { Router } from 'express';
import { createRateLimit } from '../services/rateLimit.js';

export function createAIMatchesRouter({ auth, chat, ask, commentary, ai }) {
  const router = Router();
  const takeAsk = createRateLimit({ limit: 8, windowMs: 60000 });
  function known(req, res, next) {
    if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found.' });
    next();
  }
  const handle = fn => async (req, res, next) => {
    try { await fn(req, res); }
    catch (err) { if (err.status) res.status(err.status).json({ error: err.message }); else next(err); }
  };
  function optionalAuth(req, res, next) {
    return req.headers.authorization ? auth.requireAuth(req, res, next) : next();
  }
  router.get('/:id/chat', known, handle(async (req, res) => res.json({ messages: await chat.recent(req.params.id) })));
  router.post('/:id/chat', known, auth.requireAuth, handle(async (req, res) => res.status(201).json(await chat.submit(req.user, req.body, req.params.id))));
  router.post('/:id/ask', known, optionalAuth, handle(async (req, res) => {
    // Authenticated fans get their own budget; guests share a remote-IP budget.
    if (!takeAsk(req.user ? `user:${req.user.id}` : `ip:${req.ip}`)) return res.status(429).json({ error: 'Too many questions. Try again in a minute.' });
    res.json(await ask.ask(req.body)); // answer + provenance and exact sequence used
  }));
  router.get('/:id/commentary', known, handle(async (req, res) => {
    const raw = req.query.since ?? '0';
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) return res.status(400).json({ error: 'Invalid since parameter.' });
    res.json(await commentary.recent(Number(raw)));
  }));
  router.get('/:id/ai/status', known, (req, res) => res.json({ configured: ai.configured, ...commentary.status() }));
  return router;
}
