# AGENTS.md — Contributor & AI Agent Guidelines

## Project Identity
- **Project**: Krikbuzz Live
- **Architecture**: Single-service MERN web application deployed on one Render web service.
- **Role split**: ChatGPT acts as architect/reviewer; coding agents implement verified, minimal increments.

## Locked Technical Stack
- **Language**: Plain JavaScript (ESM) only — **do not introduce TypeScript**.
- **Frontend**: React + Vite + Tailwind CSS in `client/`.
- **Backend**: Node.js + Express in `server/`.
- **Database**: MongoDB Atlas via Mongoose (`MONGODB_URI`).
- **Realtime (planned)**: Native WebSockets via `ws` on `/ws` (not implemented yet).

## Engineering Rules
1. **Inspect before editing**: Read existing files and verify git state before making changes.
2. **Keep it beginner-readable**: Use straightforward modules and shallow control flow. Avoid premature abstractions.
3. **No silent failures**: Log MongoDB, HTTP, and config errors explicitly without leaking secrets or `MONGODB_URI` credentials.
4. **Stay within milestone scope**: Do not implement auth, match simulation, WebSockets, predictions, chat, or AI until requested.
5. **Verify honestly**: Run actual builds, tests, and server checks after edits. Never invent results or claim unverified checks passed.
6. **No fabricated UI data**: Never display mock scores, teams, or fake live match feeds.
7. **Update `HANDOFF.md`**: Record exact files changed, commands run, observed results, env vars, and blockers after every milestone.
8. **Windows PowerShell tip**: If `npm.ps1` is blocked by execution policy, invoke `npm.cmd`.
