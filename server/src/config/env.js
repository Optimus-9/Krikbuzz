import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../../..');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');

/**
 * Loads environment variables from the repository root .env file (if present)
 * and returns validated server configuration.
 */
export function loadEnv() {
  const envFile = path.join(ROOT_DIR, '.env');
  if (fs.existsSync(envFile)) {
    dotenv.config({ path: envFile });
  }

  const rawPort = process.env.PORT;
  let port = 5000;

  if (rawPort !== undefined && rawPort !== '') {
    const parsedPort = Number(rawPort);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error(`Invalid PORT environment variable: "${rawPort}". Expected an integer between 1 and 65535.`);
    }
    port = parsedPort;
  }

  return {
    host: '0.0.0.0',
    port,
    nodeEnv: process.env.NODE_ENV || 'development',
    mongodbUri: process.env.MONGODB_URI ? process.env.MONGODB_URI.trim() : '',
  };
}
