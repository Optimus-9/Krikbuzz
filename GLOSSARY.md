# GLOSSARY.md — Project & Domain Terms

## Implemented Foundation Terms
- **Krikbuzz Live**: Real-time cricket broadcast web application built on a single-service MERN stack.
- **Foundation Milestone**: Minimal deployable baseline connecting React, Express, and MongoDB Atlas with health checks and single-service hosting.
- **Readiness Health Check (`GET /api/health`)**: Endpoint returning `200 {"status":"ok"}` only when both Express and the MongoDB connection are ready, or `503` with diagnostic details otherwise.
- **`MONGODB_URI`**: Standard MongoDB Atlas SRV connection string injected via environment variables.
- **Vite Dev Proxy**: Local development rule in `client/vite.config.js` forwarding `/api` and `/ws` requests from `:5173` to `:5000`.
- **Single-Service Production Hosting**: Express serving both `/api/*` endpoints and the compiled `client/dist` React bundle on `0.0.0.0:$PORT`.

## Planned Cricket & Realtime Terms (Not Yet Implemented)
- **Ball-by-Ball Stream (`/ws`)**: Upcoming native WebSocket feed powered by `ws` for low-latency match updates.
- **Match Engine**: Planned backend state/simulation module producing verified innings, overs, runs, and wickets.
- **Scorecard / Innings**: Planned cricket domain models stored in MongoDB via Mongoose.
