# Krikbuzz Live

**A realtime, AI-assisted cricket match centre built for India AI Open Round 2.**

[Live demo](https://krikbuzz-2bj3.onrender.com/) · [Source code](https://github.com/Optimus-9/Krikbuzz) · [Architecture](ARCHITECTURE.md) · [API](API.md) · [Testing](TESTING.md)

> This is a fictional T10 cricket simulation, not a feed of real-world matches. Free hosting may take approximately a minute to wake after inactivity; retry if the first request fails. The simulator resumes from persisted history after startup.

## Features

| Feature | Status |
|---|---|
| Live scoreboard, legal-ball cricket engine, scorecard and analytics | Implemented; production tested |
| Native WebSocket updates and sequence-based replay | Implemented; 50-client production test passed for ordering and fan-out spread |
| Signup, login and server-enforced fan/admin roles | Implemented; production fan authorization tested |
| Over predictions and realtime leaderboard | Implemented; production tested |
| Realtime AI-moderated chat | Implemented; production tested |
| AI-assisted commentary | Validated cached AI wording with real delivery facts; factual fallback |
| Ask the match | Grounded Gemini intent interpretation and server-calculated facts; unsupported questions refused |
| AI innings review | Three verified highlights; persisted result |
| Installable PWA and offline scoreboard | Production browser tested |
| Voice question input and spoken answers | Production browser tested; browser support varies |
| Background wicket notifications | Production browser tested; opt-in, requires running backend |
| Dark/light themes, responsive UI and optional stadium sound | Implemented and manually tested |
| Redis multi-instance fan-out | Deferred |

## Try it

Open the live demo without signing in to watch the simulated match. Create a fan account with an email and password of your choice to submit a prediction or chat. Predict before the first attempt of an over; exact bucket earns 10 points, adjacent earns 3, otherwise 0. Ask a question such as “Who is the top scorer?” or “What is the current run rate?”

### Test logins

For public evaluation, use self-service fan signup and then login. No shared production password is published. For local admin testing, configure your own `ADMIN_EMAIL` and `ADMIN_PASSWORD` before first startup; the server seeds an administrator. Never publish production admin credentials. The production admin success path was deliberately excluded from automated public smoke tests; it passed locally.

## Stack

React 19, Vite 6, Tailwind CSS 4, Node.js, Express 5, Mongoose 9.13.6, MongoDB Atlas, native WebSocket (`ws` 8), bcryptjs, JWT, Gemini 3.1 Flash Lite, Web Push. One Render service serves both the built client and API. Node 24 is recommended (production runtime); the root manifest declares Node >=20, but use Node 24 for dependency compatibility.

## Run locally

From PowerShell (use `npm` instead of `npm.cmd` on Unix-like systems):

```powershell
git clone https://github.com/Optimus-9/Krikbuzz.git
cd Krikbuzz
npm.cmd ci --include=dev
Copy-Item .env.example .env
```

Edit the private root `.env` with your own values. Use a separate development database such as `krikbuzz_dev`, not production. Generate a strong JWT secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Enable MongoDB Atlas network access for your development machine and create a database user with appropriate permissions.

```powershell
npm.cmd test
npm.cmd run build
npm.cmd start
```

Open http://localhost:5000. Health: http://localhost:5000/api/health. Alternatively run `npm.cmd run dev:server` and `npm.cmd run dev:client` in separate terminals for Vite development (default port 5173). Stop unused local servers to avoid consuming shared quotas.

### Environment configuration

See `.env.example`. Required: `MONGODB_URI`, `JWT_SECRET` (at least 32 characters). `PORT` defaults to 5000 locally; Render supplies it. `NODE_ENV` is development locally and production on Render. Configure `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.1-flash-lite`, `AI_PRIMARY=gemini`, `AI_ALLOW_ASI=false` for live AI features. Admin seeding uses `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Optional `VITE_API_TARGET` controls the dev proxy.

For notifications, generate a VAPID key pair locally:

```sh
node -e "const k=require('web-push').generateVAPIDKeys(); console.log(k)"
```

Put the public/private values into `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; set `VAPID_SUBJECT` to a valid HTTPS contact URL or mailto contact. Keep the private key private and use a separate stable pair for production. Push requires browser permission and a secure context (localhost or HTTPS).

## Deployment

Render web service, branch `main`, Node 24, build `npm ci --include=dev && npm run build`, start `npm start`, health path `/api/health`. Configure secrets in the Render environment, not Git. Use the production database `krikbuzz`. Do not run two simulators against one database.

## Evidence (December 27, 2026)

78 automated tests passed locally before the final CSS-only correction; four production smoke suites passed; nine browser acceptance checks passed. Production 50 clients × 8 deliveries = 400 ordered receipts, zero gaps/duplicates, maximum fan-out arrival spread 77 ms, observed generation interval 2,800 ms, reconnect passed. Absolute production one-way latency was **not verified** because clocks were not synchronized/calibrated. Local generation-to-receipt measurement was 106 ms. See [TESTING.md](TESTING.md) for scope and limitations.

## AI usage log

Development used Antigravity for implementation and frontend work, and ChatGPT for planning, review, targeted changes and testing guidance. Runtime Gemini handles constrained commentary wording generation, question interpretation, moderation and innings highlight selection. Actual score arithmetic and factual validation are performed by application code. ASI fallback is disabled in production. No claim of fresh inference on every delivery is made. See [architecture](ARCHITECTURE.md) for trade-offs. AI assistance does not replace participant responsibility for understanding the code.

## Known limitations and operational plan

- Free Render instances can sleep or restart; simulation and push stop while offline, and first-time visitors may encounter a cold start. No uninterrupted-availability guarantee through January 31, 2027. Returning PWA users can see an explicitly stale cached score.
- Cached AI wording is a compromise relative to the literal fresh-per-ball AI requirement; deterministic fallback is labeled. Provider quota/outages may also prevent moderation or new reviews.
- Single process; no Redis distribution or leader election. 50 clients tested, 100 configured connection cap, not a claim of 100,000-client capacity.
- Absolute production latency and numerical CLS are unverified; manual keyboard, zoom and layout tests are not full accessibility certification.
- Compact history grows over time. Monitor Atlas storage, Render workspace bandwidth/hours and Gemini quota. No history deletion to hide resource usage.
- Cricket rules are simplified (e.g. free-hit run-outs are not modeled separately). Process-local request budgets reset on restart.

Reported project spend: INR 0 at verification. No paid infrastructure assumed.
