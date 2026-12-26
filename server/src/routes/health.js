import { Router } from 'express';

/**
 * Creates the health check router.
 * Returns HTTP 200 with exact {"status":"ok"} only when the service is ready.
 */
export function createHealthRouter(getHealthStatus) {
  const router = Router();

  router.get('/', (req, res) => {
    const status = getHealthStatus();

    if (status.ready) {
      return res.status(200).json({ status: 'ok' });
    }

    return res.status(503).json({
      status: 'error',
      database: status.state || 'disconnected',
      error: status.error || 'Service is not ready.',
    });
  });

  return router;
}
