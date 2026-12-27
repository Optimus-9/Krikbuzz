import { Router } from 'express';

export function createBonusMatchesRouter({ auth, summary, push }) {
  const router = Router();
  function known(req,res,next) { if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found.' }); next(); }
  const handle = fn => async (req,res,next) => { try { await fn(req,res); } catch (err) { if (err.status) res.status(err.status).json({ error: err.message }); else next(err); } };
  router.get('/:id/summary', known, handle(async (req,res) => res.json(await summary.latest())));
  router.post('/:id/summary', known, handle(async (req,res) => res.json(await summary.generate(req.body))));
  router.get('/:id/push', known, (req,res) => res.json(push.status()));
  router.post('/:id/push/subscribe', known, auth.requireAuth, handle(async (req,res) => res.json(await push.subscribe(req.user, req.body))));
  router.post('/:id/push/unsubscribe', known, auth.requireAuth, handle(async (req,res) => res.json(await push.remove(req.user, req.body))));
  return router;
}
