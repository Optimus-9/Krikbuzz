import { createServer } from 'node:http';
import { historyPages } from './services/historyStream.js';
import { createWebSocketHub } from './services/webSocketHub.js';
import { toPublicDelivery } from './engine/cricketEngine.js';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';
import { createDeliveryRepository } from './repositories/deliveryRepository.js';
import { createMatchSimulator } from './services/matchSimulator.js';
import { User } from './models/User.js';
import { Prediction } from './models/Prediction.js';
import { createAuthService } from './services/authService.js';
import { createPredictionService } from './services/predictionService.js';
import { ChatMessage } from './models/ChatMessage.js';
import { CommentaryTemplate } from './models/CommentaryTemplate.js';
import { createAIProvider } from './services/aiProvider.js';
import { createChatService } from './services/chatService.js';
import { createAskService } from './services/askService.js';
import { createCommentaryService } from './services/commentaryService.js';
import { InningsSummary } from './models/InningsSummary.js';
import { PushSubscription } from './models/PushSubscription.js';
import { createSummaryService } from './services/summaryService.js';
import { createPushService, vapidConfig, createPushTransport } from './services/pushService.js';

async function startServer() {
  const env = loadEnv();
  const auth = createAuthService({ User, secret: process.env.JWT_SECRET });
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
      await User.createIndexes();
      await Prediction.createIndexes();
      await ChatMessage.createIndexes();
      await InningsSummary.createIndexes();
      await PushSubscription.createIndexes();
      await auth.seedAdmin(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
    } catch (err) {
      console.error('[server] Failed to initialize match or indexes:', err?.name || 'Error');
      throw new Error('Startup initialization failed. Check database and admin configuration.');
    }
  } else {
    console.warn('[sim] Database not ready; simulator timer will not start.');
  }

  let hub;
  const predictions = createPredictionService({ Prediction, simulator, repository: deliveryRepository,
    broadcast: (matchId, event) => hub?.broadcast(matchId, event) });
  const ai = createAIProvider();
  const broadcast = (matchId, event) => hub?.broadcast(matchId, event);
  const chat = createChatService({ ChatMessage, ai, broadcast });
  const ask = createAskService({ ai, simulator, repository: deliveryRepository, publicBall: toPublicDelivery });
  const commentary = createCommentaryService({ Template: CommentaryTemplate, ai, simulator, repository: deliveryRepository,
    publicBall: toPublicDelivery, broadcast });
  console.log(`[ai] Configured providers: ${ai.configured.map(p => `${p.provider}/${p.model}`).join(', ') || 'none'}`);
  const summary = createSummaryService({ Summary: InningsSummary, ai, simulator, repository: deliveryRepository, publicBall: toPublicDelivery, broadcast });
  const vapid = vapidConfig(process.env);
  let sendNotification = null;
  if (vapid) {
    try {
      const lib = await import('web-push');
      const webpush = typeof lib.default?.generateRequestDetails === 'function' ? lib.default : lib;
      if (typeof webpush.generateRequestDetails !== 'function') throw new Error('Unsupported web-push module');
      sendNotification = createPushTransport(webpush);
    }
    catch { console.warn('[push] Web Push library unavailable; alerts disabled.'); }
  }
  const push = createPushService({ Subscription: PushSubscription, simulator, vapid, sendNotification });
  console.log(`[push] Wicket alerts ${push.status().enabled ? 'enabled' : 'disabled (optional configuration)'}.`);
  const app = createApp({
    auth, predictions, simulator, aiFeatures: { chat, ask, commentary, ai }, bonuses: { summary, push },
    serveClient,
    getMatchState: () => simulator.getState(),
    streamBallsSince: (matchId, since, signal) => historyPages({
      since, through: simulator.getState().lastSeq, signal,
      readPage: (after, through, limit) => deliveryRepository.findRange(matchId, after, through, limit),
      toBall: raw => commentary.decorate(toPublicDelivery(raw)),
    }),
  });

  const server = createServer(app);
  hub = createWebSocketHub({
    server,
    simulator,
    decorateBall: commentary.decorate,
    readPage: async (matchId, after, through, limit) =>
      (await deliveryRepository.findRange(matchId, after, through, limit)).map(toPublicDelivery),
  });
  if (dbResult.connected) {
    predictions.start();
    await commentary.start(); // loads cached wording/recent facts, not an LLM call
    push.start();
    await simulator.start();
  }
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
    await predictions.stop();
    await commentary.stop();
    await push.stop();
    await summary.stop();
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
