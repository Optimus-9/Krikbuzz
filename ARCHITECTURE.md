# ARCHITECTURE.md — System Architecture

## Repository Structure
```text
Krikbuzz/
  package.json          # Root npm workspaces & task scripts
  .env.example          # Required environment variable placeholders
  client/               # React + Vite + Tailwind CSS frontend
    index.html
    vite.config.js      # Proxies /api and /ws in dev
    src/
      App.jsx           # Honest connection status UI
      index.css         # Tailwind v4 + broadcast color tokens
      main.jsx
  server/               # Node.js + Express + Mongoose backend
    src/
      app.js            # Express app factory, API routes, static SPA serving
      index.js          # Boot sequence, 0.0.0.0:PORT binding, graceful shutdown
      config/
        env.js          # Root .env loading & PORT validation
        db.js           # Mongoose connect, sanitized error reporting, readiness state
      routes/
        health.js       # GET /api/health
    tests/
      health.test.js    # Node built-in test runner checks
```

## Runtime Topologies

### Development (Two Processes)
- **Frontend (`npm run dev:client`)**: Vite serves React on `http://localhost:5173` and proxies `/api/*` -> `http://localhost:5000` and `/ws` -> `ws://localhost:5000`.
- **Backend (`npm run dev:server`)**: Express runs with `node --watch src/index.js --api-only` on `0.0.0.0:5000`.

### Production (Single Render Web Service)
```text
Browser ──GET /──────────────▶ Express (0.0.0.0:$PORT) ──▶ client/dist/index.html
        ──GET /api/health────▶ Express (/api/health)   ──▶ Mongoose readyState ──▶ MongoDB Atlas
```
1. Build produces static bundle in `client/dist/`.
2. `npm start` starts one Node/Express process on `0.0.0.0:$PORT`.
3. `/api/*` routes are evaluated before static files; unknown `/api/*` paths return `404` JSON.
4. Remaining `GET`/`HEAD` requests serve static assets or fall back to `client/dist/index.html`.

## Unimplemented Layers (Reserved for Later Tasks)
- Native WebSocket server (`ws`) attached to the Node HTTP server on `/ws`.
- Mongoose schemas and match state persistence.
- Cricket simulation engine, authentication, chat, predictions, and AI features.
