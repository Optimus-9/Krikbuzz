import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { CLIENT_DIST_DIR } from './config/env.js';
import { getDatabaseStatus } from './config/db.js';
import { createInitialMatchState, toPublicMatchState } from './engine/cricketEngine.js';
import { createHealthRouter } from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';
import { createAuthRouter } from './routes/auth.js';
import { createFanMatchesRouter } from './routes/fanMatches.js';
import { createAIMatchesRouter } from './routes/aiMatches.js';
import { createBonusMatchesRouter } from './routes/bonusMatches.js';

/**
 * Builds and configures the Express application.
 */
export function createApp(options = {}) {
  const {
    auth = null,
    predictions = null,
    simulator = null,
    aiFeatures = null,
    bonuses = null,
    getHealthStatus = getDatabaseStatus,
    getMatchState = () => toPublicMatchState(createInitialMatchState()),
    getBallsSince = async () => [],
    streamBallsSince = null,
    clientDistDir = CLIENT_DIST_DIR,
    serveClient = process.env.NODE_ENV === 'production',
  } = options;

  const app = express();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (req.path === '/api' || req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json());

  // API routes
  app.use('/api/health', createHealthRouter(getHealthStatus));
  if (auth) app.use('/api/auth', createAuthRouter(auth));
  if (auth && predictions && simulator) {
    app.use('/api/matches', createFanMatchesRouter({ auth, predictions, simulator }));
  }
  if (auth && aiFeatures) app.use('/api/matches', createAIMatchesRouter({ auth, ...aiFeatures }));
  if (auth && bonuses) app.use('/api/matches', createBonusMatchesRouter({ auth, ...bonuses }));
  app.use('/api/matches', createMatchesRouter({ getMatchState, getBallsSince, streamBallsSince }));

  // Keep unknown /api requests returning JSON rather than falling through to SPA HTML
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  const indexHtmlPath = path.join(clientDistDir, 'index.html');

  if (serveClient) {
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(clientDistDir));

      // SPA fallback for client-side routes
      app.use((req, res, next) => {
        if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/ws')) {
          return res.sendFile(indexHtmlPath);
        }
        return next();
      });
    } else {
      console.error(`[server] Compiled frontend not found at ${indexHtmlPath}. Run "npm run build" first.`);
      app.get('/', (req, res) => {
        res.status(503).json({
          status: 'error',
          error: 'Frontend build not found. Run "npm run build" before starting the production server.',
        });
      });
    }
  } else {
    app.get('/', (req, res) => {
      res.status(200).json({
        service: 'krikbuzz-live-api',
        mode: 'development-api',
        healthEndpoint: '/api/health',
      });
    });
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: 'Invalid or oversized request.' });
    // Do not return database error details or credentials to callers.
    console.error('[api] Request failed:', err.name || 'Error');
    return res.status(500).json({ error: 'Request failed. Please try again.' });
  });
  return app;
}
