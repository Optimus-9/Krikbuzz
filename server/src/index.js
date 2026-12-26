import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';

async function startServer() {
  const env = loadEnv();
  const isApiOnlyDev = process.argv.includes('--api-only');
  const serveClient = !isApiOnlyDev;

  console.log(`[server] Starting Krikbuzz Live (env=${env.nodeEnv}, serveClient=${serveClient})...`);

  await connectDatabase(env.mongodbUri);

  const app = createApp({ serveClient });
  const server = app.listen(env.port, env.host, () => {
    console.log(`[server] Listening on http://${env.host}:${env.port}`);
  });

  server.on('error', (err) => {
    console.error('[server] Failed to bind HTTP server:', err.message);
    process.exit(1);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}. Shutting down gracefully...`);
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
