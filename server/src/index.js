import { createServer } from 'node:http';
import { createWebSocketHub } from './services/webSocketHub.js';
import { toPublicDelivery } from './engine/cricketEngine.js';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';
import { createDeliveryRepository } from './repositories/deliveryRepository.js';
import { createMatchSimulator } from './services/matchSimulator.js';

async function startServer() {
  const env = loadEnv();
  const isApiOnlyDev = process.argv.includes('--api-only');
  const serveClient = !isApiOnlyDev;

  console.log(`[server] Starting Krikbuzz Live (env=${env.nodeEnv}, serveClient=${serveClient})...`);

  const dbResult = await connectDatabase(env.mongodbUri);
  const deliveryRepository = createDeliveryRepository();
  const simulator = createMatchSimulator({ repository: deliveryRepository });

  if (dbResult.connected) {
    try {
      await deliveryRepository.ensureIndexes();
      await simulator.recover();
      await simulator.start();
    } catch (err) {
      console.error('[sim] Failed to recover/start simulator:', err?.message || err);
    }
  } else {
    console.warn('[sim] Database not ready; simulator timer will not start.');
  }

  const app = createApp({
    serveClient,
    getMatchState: () => simulator.getState(),
    getBallsSince: (matchId, since) => deliveryRepository.findSince(matchId, since),
  });

  const server = createServer(app);
  const hub = createWebSocketHub({
    server,
    simulator,
    readPage: async (matchId, after, through, limit) =>
      (await deliveryRepository.findRange(matchId, after, through, limit)).map(toPublicDelivery),
  });
  server.listen(env.port, env.host, () => {
    console.log(`[server] Listening on http://${env.host}:${env.port}`);
  });

  server.on('error', (err) => {
    console.error('[server] Failed to bind HTTP server:', err.message);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Received ${signal}. Shutting down gracefully...`);
    await hub.close();
    await simulator.stop();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err.message);
  process.exit(1);
});
