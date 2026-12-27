# API contract

Base: `https://krikbuzz-2bj3.onrender.com` or `http://localhost:5000`. JSON requests use `Content-Type: application/json`; protected routes use `Authorization: Bearer <token>`. Match ID is `demo`. Examples are illustrative, not fixed match facts.

| Method | Path | Auth | Request / response |
|---|---|---|---|
| GET | /api/health | No | 200 `{ "status": "ok" }` when ready; 503 when unready |
| POST | /api/auth/signup | No | `{email,password,name}` → `{token,user}` |
| POST | /api/auth/login | No | `{email,password}` → `{token,user}` |
| GET | /api/matches | No | `{matches:[...]}` current match snapshot |
| GET | /api/matches/demo/balls?since=42 | No | `{balls:[...]}` ordered seq > 42 through captured head |
| GET | /api/matches/demo/predictions | Fan | Own predictions |
| POST | /api/matches/demo/predictions | Fan | `{innings,over,bucket}`; 201 on accepted pick |
| GET | /api/matches/demo/leaderboard | No | `{leaderboard:[...]}` |
| GET | /api/matches/demo/chat | No | `{messages:[...]}` |
| POST | /api/matches/demo/chat | Fan | `{text}`; 201 if approved |
| POST | /api/matches/demo/ask | Optional | `{question}` → `{answer,...}` with provenance |
| GET | /api/matches/demo/commentary?since=42 | No | Recent commentary |
| GET | /api/matches/demo/ai/status | No | Provider/cache status |
| POST | /api/matches/demo/simulate | Admin | Trigger one serialized delivery; `{ball}` |
| GET | /api/matches/demo/summary | No | Latest completed innings review `{summary}` |
| POST | /api/matches/demo/summary | See server route | `{innings}`; generate review if needed |
| GET | /api/matches/demo/push | No | Push enabled flag and public key when enabled |

Push subscription write operations are handled by the authenticated browser controls; consult the current bonus routes for exact write schemas. No private key is exposed to browsers.

## WebSocket

Connect `wss://krikbuzz-2bj3.onrender.com/ws?matchId=demo&since=42` (local `ws://localhost:5000`). Each delivery message has `type: "ball"` and integer `seq`; fields include `matchId`, `cycle`, `innings`, `inningsNumber`, `over`, `attemptInOver`, `isLegal`, `isWicket`, runs and score. Replayed events precede live events. Persist the last applied sequence, reconnect with it, ignore duplicates, recover missing sequence ranges. Chat/leaderboard/commentary updates also use realtime messages; do not count them as balls.

Prediction example: `{"innings":51,"over":5,"bucket":"6-10"}`. Use actual upcoming innings/over from current state, not this historical example. Allowed strings: `0-5`, `6-10`, `11+`.

Errors are JSON with an error message where possible. Invalid inputs/since can return 400; invalid auth 401; insufficient role 403; unknown match 404; duplicate/locked or concurrent conflicts are rejected; abuse 422; rate limit 429; unavailable dependencies 503. History streams may terminate on deadline/disconnect; retry from the last confirmed cursor. A healthy HTTP endpoint does not independently establish every downstream feature is healthy.
