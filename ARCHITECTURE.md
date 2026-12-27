# Architecture

## Current topology

```mermaid
flowchart TD
  B[React client / PWA] <-->|REST and WebSocket| N[Single Express + ws process]
  N --> A[Auth and fan services]
  N --> S[Serialized T10 simulator]
  S --> E[Pure cricket reducer]
  S --> D[(MongoDB Atlas delivery log)]
  D --> H[Replay and recovery]
  H --> N
  S --> P[Prediction settlement / notifications]
  N --> G[AI services]
  G --> L[Gemini API]
  A --> M[(Users / predictions / chat)]
  G --> C[(Commentary templates / summaries)]
  P --> W[Web Push service]
  W --> B
```

The server serves the compiled React frontend and API from one origin. The simulator is a single serialized producer; do not scale replicas without separating producer ownership. The client is not authoritative for scores, roles or points.

## Cricket and persistence

`server/src/engine/cricketEngine.js` reduces delivery facts to match state; `matchData.js` supplies fictional teams and players. `matchSimulator.js` generates outcomes at a target 2.8-second interval, commits the compact event, then publishes. Wides and no-balls do not advance legal balls; six legal balls complete an over. Innings end on the configured limit, wickets or chase completion. Free-hit dismissal handling is simplified.

`Delivery.js` stores compact facts (match `m`, sequence `s`, cycle `c`, innings `i`, outcome, runs, legal/wicket flags, totals and timestamps). Unique compound index `{m:1,s:1}` prevents duplicate sequence numbers and supports ordered lookup. Public JSON expands these keys. No repeated full scorecard per event. Sequence and innings identifiers increase across cycles; display innings number is 1 or 2. On restart, read the latest event and reconstruct its cycle; completed cycles transition to the next one. No fictional backfill for downtime.

| Collection | Responsibility |
|---|---|
| deliveries | Durable authoritative event history |
| users | Identity, password hash, role |
| predictions | User/innings/over bucket and settlement |
| chatmessages | Approved match chat history |
| commentarytemplates | Validated AI-generated wording cache |
| inningssummaries | Persisted AI-curated completed-innings review |
| pushsubscriptions | Opt-in browser notification subscriptions |

## Reconnect and replay

```mermaid
sequenceDiagram
  participant F as Fan
  participant H as WebSocket hub
  participant D as MongoDB
  participant S as Simulator
  F->>H: Connect with matchId=demo and since=lastSeq
  H->>H: Establish replay boundary
  H->>D: Read ordered history through boundary in pages
  S->>D: Commit new delivery
  S->>H: Publish committed delivery
  H->>H: Hold new live delivery during replay
  D-->>H: Historical deliveries
  H-->>F: Missing balls in sequence
  H-->>F: Buffered live balls, then live stream
```

`webSocketHub.js` coordinates catch-up and live events; client `useLiveMatch.js` and `liveMatchState.mjs` track sequence, deduplicate and recover gaps. Heartbeats detect dead connections; slow clients face backpressure protection. REST history uses bounded pages, captured head, streaming JSON and a deadline rather than materializing the entire log. A disconnected or aborted client can resume from its last applied sequence. Current protections include 100 WS connections, 16 history streams, 256-document REST pages and 120-second history deadline. These are limits, not demonstrated maximum sustainable capacity.

## Predictions and authentication

Passwords are hashed with bcryptjs. JWT verification and database-authoritative role checks protect write endpoints; signup cannot assign admin. A global auth workload guard limits expensive operations (120/minute and four concurrent); not a comprehensive distributed brute-force defense. Predictions use global innings and one-based over identifiers. First attempt locks the over even if illegal; duplicate picks are rejected. Exact bucket earns 10, adjacent 3, otherwise 0. Settlement broadcasts leaderboard updates; void states handle incomplete eligible overs. REST/WS agreement was tested. Crash at every possible settlement boundary was not exhaustively tested.

## AI design

- Commentary: generate constrained wording for outcome classes; validate against an allowed grammar and cache persistently. Attach exact batter/score facts in code. Missing wording never delays delivery; factual fallback is labeled. This is not fresh model inference per ball.
- Ask: model interprets supported question intent; server reads stored match facts, computes exact values and returns provenance and as-of sequence. Unsupported facts are refused; supported questions can use deterministic fallback when provider fails.
- Chat: authenticated attempts are limited to five per ten seconds. Validate content, request AI moderation, persist approved messages, then broadcast. Abuse returns 422; unavailable/invalid moderation fails closed rather than silently approving.
- Summary: derive facts from completed innings and let model select three distinct validated highlights. Persist results and coalesce concurrent generation. Factual baseline remains available before AI review.
- Provider: Gemini primary, ASI disabled. Application budgets 12 requests/minute, 350/rolling day, four concurrent; summary generation additionally capped at 40 attempts/day per process and 40 successful new reviews/day in storage. Local budgets reset after restart; provider quota is shared with development.

## PWA, voice and notifications

Versioned service worker precaches the app shell; offline public scoreboard snapshot is clearly identified as stale. Private chat, auth and prediction data are not intentionally cached by the offline snapshot mechanism. Reconnect fetches missed events. Speech recognition populates a reviewable question; speech synthesis reads the response where supported. Push subscriptions are authenticated opt-in; server sends encrypted notifications for committed wickets via Web Push, with endpoint validation, bounded sending and expired subscription cleanup. Push does not work when the backend sleeps. Stadium audio is gesture-enabled and live-only, with conservative replay/visibility gating; it may suppress valid events during catch-up to avoid historical cues.

## Scale and trade-offs

Current deployment: one Render service, Atlas free cluster, Gemini free quota. Tested 50 concurrent clients, not 100,000. At 100,000 viewers with one 1 KB event every 2.8 seconds, ball fan-out alone is approximately 35,714 messages/s or 35.7 MB/s before overhead. The configured connection cap would reject excess clients first. CPU, socket memory, egress, reconnect storms and AI quotas follow.

Future design: separate a single leader-coordinated producer from horizontally scaled WS gateways, use Redis pub/sub to distribute committed events, retain durable MongoDB/event-store history for replay, share rate limits, cache static assets, and handle reconnects with bounded concurrency. Redis pub/sub is not the replay store. These changes are proposed, not implemented.

At continuous simulation, ~30,857 deliveries/day would exceed the observed 500/day Gemini quota if each required its own inference. Cached wording trades strict per-ball generation for non-blocking affordable operation. A future batch-generation architecture or funded provider could improve this. Storage planning used 350 bytes/event including estimated indexes, ~380 MB total over 35 days; actual growth and shared Atlas quota need monitoring. Render idle sleep remains an availability limitation; recovery does not imply uninterrupted simulation.
