import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { CLIENT_DIST_DIR } from './config/env.js';
import { getDatabaseStatus } from './config/db.js';
import { createInitialMatchState, toPublicMatchState } from './engine/cricketEngine.js';
import { createHealthRouter } from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';

/**
 * Builds and configures the Express application.
 */
export function createApp(options = {}) {
  const {
    getHealthStatus = getDatabaseStatus,
    getMatchState = () => toPublicMatchState(createInitialMatchState()),
    getBallsSince = async () => [],
    clientDistDir = CLIENT_DIST_DIR,
    serveClient = process.env.NODE_ENV === 'production',
  } = options;

  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  // API routes
  app.use('/api/health', createHealthRouter(getHealthStatus));
  app.use('/api/matches', createMatchesRouter({ getMatchState, getBallsSince }));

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

  return app;
}
