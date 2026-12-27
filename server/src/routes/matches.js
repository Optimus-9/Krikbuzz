import { Router } from 'express';
import { sendHistory } from '../services/historyStream.js';
import { toPublicDelivery } from '../engine/cricketEngine.js';
import { isKnownMatchId } from '../engine/matchData.js';

/**
 * Parses and validates the `since` query parameter.
 * Omitted `since` defaults to 0.
 * Accepts only nonnegative safe integers in plain base-10 digit form.
 */
function parseSinceParam(rawSince) {
  if (rawSince === undefined) {
    return { valid: true, value: 0 };
  }
  if (typeof rawSince !== 'string' || !/^\d+$/.test(rawSince)) {
    return { valid: false, value: null };
  }
  const parsed = Number(rawSince);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed };
}

/**
 * Creates the matches REST API router:
 * - GET /api/matches
 * - GET /api/matches/:id/balls?since=0
 */
export function createMatchesRouter({ getMatchState, getBallsSince, streamBallsSince = null }) {
  const router = Router();
  let activeHistory = 0;

  router.get('/', (req, res) => {
    try {
      const match = getMatchState();
      return res.status(200).json({ matches: [match] });
    } catch (err) {
      console.error('[matches] Failed to read match state:', err?.message || err);
      return res.status(500).json({ error: 'Failed to load match state' });
    }
  });

  router.get('/:id/balls', async (req, res) => {
    const matchId = req.params.id;
    if (!isKnownMatchId(matchId)) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const sinceResult = parseSinceParam(req.query.since);
    if (!sinceResult.valid) {
      return res.status(400).json({
        error: 'Invalid "since" parameter. Expected a nonnegative safe integer.',
      });
    }

    if (streamBallsSince) {
      if (req.method === 'HEAD') return res.status(200).type('json').end();
      if (activeHistory >= 16) {
        res.setHeader('Retry-After', '2');
        return res.status(503).json({ error: 'History service busy. Retry shortly.' });
      }
      activeHistory++;
      try {
        await sendHistory(res, signal => streamBallsSince(matchId, sinceResult.value, signal));
      } catch (err) {
        if (!res.destroyed && !res.headersSent) return res.status(500).json({ error: 'Failed to load deliveries' });
        if (!res.destroyed) res.destroy(); // Never return a valid but incomplete JSON history.
      } finally { activeHistory--; }
      return;
    }

    try {
      const deliveries = await getBallsSince(matchId, sinceResult.value);
      const balls = deliveries.map((delivery) =>
        delivery.striker ? delivery : toPublicDelivery(delivery)
      );
      return res.status(200).json({ balls });
    } catch (err) {
      console.error('[matches] Failed to read delivery replay:', err?.message || err);
      return res.status(500).json({ error: 'Failed to load deliveries' });
    }
  });

  return router;
}
