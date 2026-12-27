# Krikbuzz Live

A mobile-first, real-time cricket match centre with sub-second WebSocket fan-out, ordered reconnect replay, over predictions, AI-moderated fan chat, grounded match Q&A, and live international scores.

**Live URL:** https://krikbuzz-live-tay1.onrender.com

## Features

- **M1 Auth & Roles:** JWT Bearer authentication (`POST /api/auth/signup`, `POST /api/auth/login`) with server-enforced `fan` and `admin` roles (`POST /api/matches/:id/simulate` is admin-only).
- **M2 Sequenced Live Feed & Scorecard:** Monotonic `seq` per ball stored in SQLite (`node:sqlite`), calculating runs, wickets, legal-ball overs (`X.Y`), run rate, momentum, and deterministic win probability.
- **M3 Realtime & Reconnect Replay:** Native `ws` hub at `/ws?matchId=<id>&since=<seq>` that replays missed deliveries in order, buffers concurrent live frames, deduplicates by `seq`, and fans out in `<1s`.
- **M4 Predictions & Leaderboard:** Over-bucket predictions (`0-5`, `6-10`, `11+`), locked once the over starts, unique per user/over, auto-scored on over completion (`10` exact, `3` adjacent), with streak tracking.
- **M5 Fan Chat & Moderation:** Realtime chat per match with sliding-window rate limiting (`5 msgs / 10s` → HTTP `429`) and AI/rule moderation (`422` on abuse).
- **M6 Grounded AI:** Non-blocking async ball commentary + strictly grounded `Ask the Match` Q&A (`POST /api/matches/:id/ask`) backed by stored match stats with explicit refusal on out-of-data questions.
- **M7 & Standout UX:** Responsive orange-accented broadcast UI, Key Moments filter (`4s, 6s & W`), SVG Over-by-Over chart, Stadium Roar emoji bursts, Reconnect Catch-Up card, and CricAPI live international/league scores (`GET /api/live-matches`).
- **G1 & G2:** Multi-instance WebSocket scaling via Redis Pub/Sub (`REDIS_URL`, `docker-compose.yml`) and 3-bullet AI innings summaries on innings end.
- **Bonus:** Browser wicket push notifications, offline PWA scorecard cache (`manifest.json` + `sw.js`), and Voice "Ask the Match" (Web Speech API).

## Quick Start

```bash
npm run install:all
npm run build
npm start
```

Open `http://localhost:3001`.

### Environment Variables (`server/.env`)

- `PORT` (default `3001`)
- `JWT_SECRET` (JWT signing secret)
- `SIMULATOR_INTERVAL_MS` (default `1000` — 1 ball/sec)
- `GEMINI_API_KEY` (optional — enables Gemini 3.8 Flash for commentary, moderation, and Q&A)
- `CRICAPI_KEY` (optional — enables real-world scores via CricketData.org)
- `REDIS_URL` (optional — enables multi-instance WebSocket pub/sub)

### Multi-Instance Scaling (G1)

```bash
docker compose up --build
```

Runs Redis + 2 backend instances (`3001` and `3002`) sharing events over `match:<id>:events`.

## Tests

```bash
npm test
```

Runs:
- `server/tests/contract.test.js` — Health, auth/roles, admin simulate, predictions locking/scoring, balls replay, chat rate limit & moderation `422`, grounded Ask AI & refusal.
- `server/tests/ws-load.test.js` — 50 concurrent WebSocket clients receiving live balls within `<1s` + ordered `since=<seq>` reconnect replay.
- `server/tests/g1-g2.test.js` — Cross-instance pub/sub fan-out (G1) and 3-highlight innings summary (G2).
