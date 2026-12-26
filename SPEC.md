# SPEC.md — Krikbuzz Live Specification

## 1. Current Milestone: Foundation (Implemented)

### Functional Requirements
1. **Workspace Layout**: Root npm workspace managing `client/` (React) and `server/` (Express).
2. **Server Boot & Network Binding**:
   - Reads `PORT` (defaults to `5000`), `NODE_ENV`, and `MONGODB_URI` from environment variables (loading root `.env` locally when present).
   - Binds HTTP server explicitly to `0.0.0.0:$PORT`.
3. **Database Connection**:
   - Connects Mongoose to MongoDB Atlas using `MONGODB_URI`.
   - Logs explicit failures when `MONGODB_URI` is missing or connection fails, with credentials redacted.
4. **Health / Readiness Endpoint (`GET /api/health`)**:
   - **Ready (`mongoose.connection.readyState === 1`)**: HTTP `200`, JSON `{"status":"ok"}` (exact payload).
   - **Not Ready (`readyState !== 1`)**: HTTP `503`, JSON `{"status":"error","database":"<state>","error":"<reason>"}`.
5. **Single-Service Production Hosting**:
   - Express serves compiled `client/dist` static files and SPA fallback for non-`/api` GET/HEAD routes.
   - Unknown `/api/*` routes return `404` JSON instead of HTML.
6. **Development Proxy**:
   - Vite dev server proxies `/api` (`http://localhost:5000`) and future `/ws` (`ws://localhost:5000`).
7. **Minimal Frontend**:
   - Queries `GET /api/health` and displays honest service status (`SERVICE READY`, `NOT READY`, `UNREACHABLE`, or `CHECKING`), HTTP code, raw payload, and error detail if present.

## 2. Planned Features (Not Yet Implemented)
- User authentication and authorization
- Cricket match data models and persistence
- Ball-by-ball cricket simulation / live match ingestion
- Native WebSocket server (`/ws` using `ws`) for live score broadcast
- Match predictions, live chat, and AI commentary/insights
