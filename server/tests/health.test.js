import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../src/app.js';

async function startTestServer(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
      });
    });
    server.on('error', reject);
  });
}

async function closeTestServer(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('GET /api/health', () => {
  it('returns 200 and exact {"status":"ok"} when the service is ready', async () => {
    const app = createApp({
      serveClient: false,
      getHealthStatus: () => ({ ready: true, state: 'connected', error: null }),
    });
    const { server, baseUrl } = await startTestServer(app);

    try {
      const response = await fetch(`${baseUrl}/api/health`);
      const text = await response.text();

      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type') || '', /application\/json/);
      assert.equal(text, '{"status":"ok"}');
      assert.deepEqual(JSON.parse(text), { status: 'ok' });
    } finally {
      await closeTestServer(server);
    }
  });

  it('returns 503 with explicit error details when database is not ready', async () => {
    const app = createApp({
      serveClient: false,
      getHealthStatus: () => ({
        ready: false,
        state: 'disconnected',
        error: 'MONGODB_URI environment variable is not set.',
      }),
    });
    const { server, baseUrl } = await startTestServer(app);

    try {
      const response = await fetch(`${baseUrl}/api/health`);
      const body = await response.json();

      assert.equal(response.status, 503);
      assert.deepEqual(body, {
        status: 'error',
        database: 'disconnected',
        error: 'MONGODB_URI environment variable is not set.',
      });
    } finally {
      await closeTestServer(server);
    }
  });

  it('returns 404 JSON for unknown /api routes', async () => {
    const app = createApp({
      serveClient: false,
      getHealthStatus: () => ({ ready: true, state: 'connected', error: null }),
    });
    const { server, baseUrl } = await startTestServer(app);

    try {
      const response = await fetch(`${baseUrl}/api/does-not-exist`);
      const body = await response.json();

      assert.equal(response.status, 404);
      assert.deepEqual(body, { error: 'API route not found' });
    } finally {
      await closeTestServer(server);
    }
  });

  it('serves both compiled frontend HTML and /api/health from the same Express app', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krikbuzz-dist-'));
    fs.writeFileSync(
      path.join(tempDir, 'index.html'),
      '<!doctype html><html><body><div id="root">Krikbuzz Test</div></body></html>',
      'utf8'
    );

    const app = createApp({
      serveClient: true,
      clientDistDir: tempDir,
      getHealthStatus: () => ({ ready: true, state: 'connected', error: null }),
    });
    const { server, baseUrl } = await startTestServer(app);

    try {
      const htmlResponse = await fetch(`${baseUrl}/`);
      const html = await htmlResponse.text();
      assert.equal(htmlResponse.status, 200);
      assert.match(html, /Krikbuzz Test/);

      const healthResponse = await fetch(`${baseUrl}/api/health`);
      const healthText = await healthResponse.text();
      assert.equal(healthResponse.status, 200);
      assert.equal(healthText, '{"status":"ok"}');
    } finally {
      await closeTestServer(server);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
