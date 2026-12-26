# Krikbuzz Live

A real-time, mobile-first cricket match centre built for sub-second WebSocket fan-out, ordered reconnect replay, live over predictions, AI-moderated fan chat, and grounded match Q&A.

## Features Implemented

- **M1 Auth & Roles:** JWT Bearer auth (`POST /api/auth/signup`, `POST /api/auth/login`), server-enforced `fan` and `admin` roles (`POST /api/matches/:id/simulate` is admin-only).
- **M2 Sequenced Live Feed & Scorecard:** Monotonically increasing `seq` per ball in SQLite (`node:sqlite`), exact runs, wickets, legal-ball overs (`X.Y`), and run rate.
- **M3 Realtime & Reconnect Replay:** Native `ws` hub at `/ws?matchId=<id>&since=<seq>` that replays missed balls in order, buffers concurrent live balls, deduplicates by `seq`, and fans out to 50+ clients in `<1s`.
- **M4 Predictions & Leaderboard:** Over-bucket predictions (`0-5`, `6-10`, `11+`), locked once the over starts, unique per user/over, auto-scored on over completion (`10` exact, `3` adjacent).
- **M5 Fan Chat & Moderation:** Realtime chat with sliding-window rate limiting (`5 msgs / 10s` → HTTP `429`) and AI/rule moderation blocking abuse (`422`).
- **M6 Grounded AI:** Non-blocking async ball commentary + strictly grounded `Ask the Match` Q&A (`POST /api/matches/:id/ask`) that refuses questions not backed by stored match data. Supports Gemini, Groq, or OpenRouter with deterministic fallback.
- **M7 & Standout UX:** Mobile-first PWA, AI "While You Were Away" reconnect catch-up card, Momentum Pulse bar, Stadium Roar live emoji bursts, and SVG Over-by-Over Worm Chart.
- **G1 & G2:** Optional Redis Pub/Sub (`REDIS_URL`) for multi-instance WebSocket scaling, plus 3-bullet AI innings summaries.
- **Bonus:** Browser wicket push notifications, offline PWA scorecard cache, and Voice "Ask the Match" (Web Speech API).

## Quick Start

```bash
cd krikbuzz-live
npm run install:all
npm run build
npm start
```

Open `http://localhost:3001` (or run `npm run dev:server` + `npm run dev:client` in two terminals for hot reload).

### Demo Credentials
- **Fan:** `fan@krikbuzz.live` / `fan123`
- **Admin:** `admin@krikbuzz.live` / `admin123`

## Tests

```bash
cd krikbuzz-live
npm test
```

Runs:
- `tests/contract.test.js`: Health, auth/roles, admin simulate, predictions locking/scoring, balls replay, chat rate limit & moderation `422`, grounded Ask AI & refusal.
- `tests/ws-load.test.js`: 50 concurrent WebSocket clients receiving live balls within `<1s` + reconnect `since=<seq>` ordered replay.
