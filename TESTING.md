# Verification report — December 27, 2026

Evidence from participant-run commands and manual acceptance, not an independent certification. Final backend baseline `cfea4ae`; subsequent mobile CSS correction was manually verified locally. Confirm final deployment commit and post-CSS build/test logs before claiming those as verified.

## Automated and integration

| Check | Observed result |
|---|---|
| `npm.cmd test` | 78/78 passed, 4 suites, zero failures/skips (before final CSS correction) |
| `npm.cmd run build` | Vite 6.4.6, 43 modules; HTML/CSS/JS gzip 101.60 KB (before final CSS correction) |
| `npm.cmd audit --omit=dev` | 0 known vulnerabilities reported |
| `git diff --check` | Clean at engineering baseline |
| Git history credential scan | No matches for selected patterns; actual .env paths absent in history, ignored; only .env.example tracked |

Tests cover reducer/legal-ball rules, replay, auth, prediction locks, chat moderation, AI grounding, push security, stadium event gating and resource protections. Some automated tests use mocked persistence/providers; production smoke checks complement them.

## Production smoke suites

- `checkRealtime.js`: 50 clients × 8 balls = 400 ordered receipts, zero gaps/duplicates, maximum fan-out arrival spread 77 ms, maximum observed generation interval 2,800 ms, reconnect 3141→3145 contiguous. Raw cross-clock differences −1848 to −1604 ms; absolute one-way latency UNVERIFIED. Local sample: 6 ms spread, 106 ms generation-to-receipt, 2813 ms interval.
- `checkFanFeatures.js --production`: signup/login, duplicate email, invalid password/token, fan/admin separation; accepted prediction, rejected duplicate and late pick; innings 51 over 5 settled 11 runs, 11+, +3 adjacent points, REST/WS agreement. Positive admin path skipped in production, passed locally.
- `checkAIFeatures.js --production`: eight recent stored balls validated; REST/WS commentary; Gemini grounded answer at seq 3185 (Dhruv Patel 28 from 9); unsupported refusal; approved chat persisted/broadcast; abusive 422 not persisted or broadcast; five accepted, sixth 429.
- `checkBonusFeatures.js --production`: PWA manifest/service worker, push configuration, Gemini review seq 3149 (Lime Strikers 100/2 in 10 overs; Vivaan Kapoor 49 from 29; five fours/seven sixes; run rate 10.00), persisted result returned unchanged.

## Manual checks

Production browser acceptance 9/9: desktop/mobile stability, theme, stadium effects, voice input, read-aloud, PWA install, offline refresh, reconnect and actual wicket push with tab closed. Final recovery/cleanup 5/5: live connection, score/feed updates, fan1 10 points, QA accounts gone from display, original chat retained. Fresh incognito repository/site access, repository eligibility, signed-out scoreboard, discoverability, keyboard focus and 200% zoom checked. Actual phone testing uncovered scroll trapping; CSS touch scroll-chaining correction subsequently passed 10/10 local manual checks including all seven panels, no horizontal overflow and stable forms/desktop. Post-deployment phone retest not independently confirmed here.

## Recovery incident

At approximately 17:26 IST a 502 was observed, cached score remained visible. Fresh startup at 17:28 recovered sequence 3689; health HTTP 200 and subsequent five browser checks passed. Cause consistent with cold start/restart, not definitively established. Later health at 18:22 IST returned 200. This does not prove continuous availability or final CSS version.

## Reproduce

```powershell
npm.cmd test
npm.cmd run build
npm.cmd audit --omit=dev
$local = 'http://localhost:5000'
node server/scripts/checkRealtime.js $local
node server/scripts/checkFanFeatures.js $local
node server/scripts/checkAIFeatures.js $local
node server/scripts/checkBonusFeatures.js $local
```

Start the local server with a dedicated development database first. Fan/AI scripts create records; production versions require explicit `--production`, and should not be rerun casually after QA cleanup. Bonus script can generate one real summary. Read-only health: `curl.exe -i --max-time 90 https://krikbuzz-2bj3.onrender.com/api/health`.

## Evidence gaps

Absolute production latency, long-duration load, full security audit, full accessibility certification, numerical CLS, crash injection across every settlement boundary, 100-client capacity and distributed scaling are not established. Cold starts and free quotas remain real constraints. Cached AI commentary is not fresh inference per ball. No guaranteed rubric marks are claimed.
