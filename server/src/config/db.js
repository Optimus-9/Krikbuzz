import dns from "node:dns";

if (process.env.NODE_ENV !== "production") {
  dns.setServers(["8.8.8.8", "8.8.4.4"]);
}
import mongoose from 'mongoose';

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let lastError = null;
let listenersRegistered = false;

function sanitizeErrorMessage(message) {
  if (!message) {
    return 'Unknown MongoDB connection error.';
  }
  return String(message).replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, 'mongodb$1://[REDACTED]');
}

function registerConnectionListeners() {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    lastError = null;
    console.log('[db] MongoDB connection ready.');
  });

  mongoose.connection.on('error', (err) => {
    lastError = sanitizeErrorMessage(err?.message);
    console.error('[db] MongoDB connection error:', lastError);
  });

  mongoose.connection.on('disconnected', () => {
    if (!lastError) {
      lastError = 'MongoDB connection is disconnected.';
    }
    console.warn('[db] MongoDB disconnected.');
  });
}

/**
 * Connects to MongoDB Atlas using MONGODB_URI.
 * Reports missing credentials or connection failures explicitly without throwing away details.
 */
export async function connectDatabase(mongodbUri) {
  if (!mongodbUri) {
    lastError = 'MONGODB_URI environment variable is not set.';
    console.error(`[db] Connection failed: ${lastError}`);
    return { connected: false, error: lastError };
  }

  registerConnectionListeners();

  try {
    await mongoose.connect(mongodbUri, {
      serverSelectionTimeoutMS: 5000,
    });
    lastError = null;
    return { connected: true, error: null };
  } catch (err) {
    lastError = sanitizeErrorMessage(err?.message);
    console.error(`[db] Failed to connect to MongoDB: ${lastError}`);
    return { connected: false, error: lastError };
  }
}

/**
 * Returns the live Mongoose readiness state and latest failure reason.
 */
export function getDatabaseStatus() {
  const readyState = mongoose.connection.readyState;
  return {
    ready: readyState === 1,
    state: READY_STATES[readyState] || 'disconnected',
    error: readyState === 1 ? null : lastError,
  };
}

/**
 * Gracefully closes the Mongoose connection if open.
 */
export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
