# Krikbuzz Live

Minimal deployment-ready MERN foundation for **Krikbuzz Live** — serving a React + Vite + Tailwind CSS frontend and an Express + Mongoose backend from one Node.js web service.

## Stack (Locked)
- **Language**: JavaScript (ESM)
- **Frontend**: React 19, Vite, Tailwind CSS v4
- **Backend**: Node.js (`>=20`), Express
- **Database**: MongoDB Atlas via Mongoose
- **Realtime (planned)**: Native WebSockets (`ws`) in upcoming milestones

## Feature Status
| Area | Status | Notes |
| --- | --- | --- |
| Client/Server Workspace | Implemented | `client/` and `server/` npm workspaces |
| Express API & `GET /api/health` | Implemented | Returns `200 {"status":"ok"}` when DB is ready, `503` otherwise |
| MongoDB Connection Reporting | Implemented | Uses `MONGODB_URI`, logs explicit errors cleanly |
| Vite Dev Proxy (`/api`, `/ws`) | Implemented | Proxies to `http://localhost:5000` / `ws://localhost:5000` |
| Production Static Hosting | Implemented | Express serves `client/dist` on `0.0.0.0:$PORT` |
| Branded Status Frontend | Implemented | Shows real `/api/health` status with zero fake match data |
| WebSockets (`ws`), Auth, Match Engine, Chat, AI | Not Implemented | Deferred to future tasks |

## Local Setup

1. Copy `.env.example` to `.env` and fill in your MongoDB Atlas URI:
   - `MONGODB_URI` (required for ready state)
   - `PORT` (optional, defaults to `5000`)
   - `NODE_ENV` (`development` or `production`)
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development servers (in separate terminals):
   ```bash
   npm run dev:server
   npm run dev:client
   ```
4. Run tests and production build:
   ```bash
   npm test
   npm run build
   npm start
   ```

> **Windows PowerShell note**: If script execution policy blocks `npm`, run `npm.cmd` instead.

## Render Deployment (Single Web Service)
- **Build Command**: `npm install && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Required Environment Variables**: `MONGODB_URI`, `NODE_ENV=production` (`PORT` is provided by Render)
