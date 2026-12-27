import { Router } from 'express';

export function createFanMatchesRouter({ auth, predictions, simulator }) {
  const router = Router();
  function known(req, res, next) {
    if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found.' });
    next();
  }
  const handle = fn => async (req, res, next) => {
    try { await fn(req, res); }
    catch (err) { if (err.status) res.status(err.status).json({ error: err.message }); else next(err); }
  };
  router.get('/:id/leaderboard', known, handle(async (req, res) => res.json({ leaderboard: await predictions.leaderboard() })));
  router.get('/:id/predictions', known, auth.requireAuth, handle(async (req, res) => res.json(await predictions.own(req.user))));
  router.post('/:id/predictions', known, auth.requireAuth, handle(async (req, res) => res.status(201).json(await predictions.submit(req.user, req.body))));
  router.post('/:id/simulate', known, auth.requireAuth, auth.requireAdmin, handle(async (req, res) => {
    if (!simulator.isReady()) return res.status(503).json({ error: 'Simulator not ready.' });
    if (simulator.isStepping()) return res.status(409).json({ error: 'Delivery already in progress. Retry shortly.' });
    // Admin can trigger one genuine random delivery, through the same serialized path.
    res.json({ ball: await simulator.step() });
  }));
  return router;
}
