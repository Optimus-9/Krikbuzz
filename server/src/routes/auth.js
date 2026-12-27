import { Router } from 'express';

export function createAuthRouter(auth) {
  const router = Router();
  // Small bounded per-email throttle. No reliance on untrusted forwarded IPs.
  const attempts = new Map();
  let active = 0;
  function throttle(req, res, next) {
    const now = Date.now();
    const key = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
    if (attempts.size >= 2000) {
      for (const [id, entry] of attempts) if (entry.until <= now) attempts.delete(id);
      if (!attempts.has(key) && attempts.size >= 2000) return res.status(429).json({ error: 'Try again shortly.' });
    }
    let entry = attempts.get(key);
    if (!entry || entry.until <= now) { entry = { count: 0, until: now + 60000 }; attempts.set(key, entry); }
    if (++entry.count > 12) return res.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
    next();
  }
  const handler = (method, status) => async (req, res, next) => {
    if (active >= 8) return res.status(429).json({ error: 'Authentication is busy. Try again shortly.' });
    active++;
    try { res.status(status).json(await auth[method](req.body)); }
    catch (err) { if (err.status) res.status(err.status).json({ error: err.message }); else next(err); }
    finally { active--; }
  };
  router.post('/signup', throttle, handler('signup', 201));
  router.post('/login', throttle, handler('login', 200));
  router.get('/me', auth.requireAuth, (req, res) => res.json({ user: req.user }));
  return router;
}
