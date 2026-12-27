# Krikbuzz Live — Architecture

## 1. High-Level Overview

Krikbuzz Live is a single-repo full-stack application (`client/` + `server/`) designed for sub-second live cricket updates, zero-loss reconnects, and strictly grounded AI features.

```text
React PWA Client (client/)
   │  REST (HTTPS) + WebSocket (/ws?matchId=<id>&since=<seq>)
   ▼
Express + ws Hub (server/src/app.js, realtime.js)
   ├── Auth & Roles (auth.js) ──────────────► SQLite (users)
   ├── Ball Simulator (simulator.js) ───────► SQLite (balls, predictions)
   ├── Match Routes (routes.js) ────────────► SQLite (chat_messages)
   ├── Grounded AI (ai.js) ─────────────────► Gemini 3.8 Flash / Groq / Fallback
   ├── Live Matches (liveMatches.js) ───────► CricAPI (3-min cache + backoff)
   └── Pub/Sub Bus (realtime.js) ───────────► Redis (match:<id>:events)
```

## 2. Data Model (`server/src/db.js`)

- **`users`**: `id`, `email` (unique), `password_hash`, `name`, `role` (`fan` | `admin`).
- **`matches`**: `id` (`demo` seeded + real CricAPI matches auto-registered on demand), `title`, `team_a`, `team_b`, `status`, `current_innings`, `total_overs`.
- **`balls`**: `id`, `match_id`, `seq` (`UNIQUE(match_id, seq)`), `innings`, `over_num`, `ball_in_over`, `is_legal`, `runs`, `extras`, `extra_type`, `wicket`, `wicket_type`, `batsman`, `non_striker`, `bowler`, `commentary`.
- **`predictions`**: `id`, `user_id`, `match_id`, `innings`, `over_num`, `bucket` (`0-5` | `6-10` | `11+`), `points_awarded`, `settled` (`UNIQUE(user_id, match_id, innings, over_num)`).
- **`chat_messages`**: `id`, `match_id`, `user_id`, `user_name`, `text`, `created_at`.

## 3. Reconnect Replay (`since=<seq>`)

When a fan loses connectivity and reconnects to `/ws?matchId=<id>&since=<lastSeq>`:
1. The server marks the socket as `_replaying = true` with an empty `_buffer`.
2. Any live balls broadcast while the database query runs are pushed into `_buffer` instead of sent out-of-order.
3. The server queries `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and streams each missed ball in order (plus a 2-bullet catch-up summary if `>= 4` balls were missed).
4. Once caught up, `_replaying` flips to `false`, `_buffer` is flushed, and any frame with `seq <= _lastSentSeq` is skipped to prevent duplicates.

## 4. Non-Blocking & Grounded AI (`server/src/ai.js`)

- **Ball Commentary (Non-Blocking):** `ingestBall()` persists the ball and broadcasts it over WebSocket immediately (`<50ms`). AI commentary runs asynchronously afterward and pushes a `{ type: "commentary_update", seq, commentary }` patch.
- **Grounded Q&A ("Ask the Match"):** `computeScorecard()` aggregates exact runs, wickets, overs, strike rates, and economy from SQLite first. Only that structured JSON snapshot is passed to the LLM with a strict instruction to refuse any question not answerable from the snapshot.
- **Moderation:** Chat messages pass a fast local pattern filter + LLM moderation check before saving; abusive messages return HTTP `422` without broadcasting.

## 5. Scaling to 100,000 Fans

1. **Horizontal WebSocket Gateways:** Run multiple Node instances behind a load balancer using Redis Pub/Sub (`REDIS_URL`), already wired in `realtime.js` and `docker-compose.yml`.
2. **Reconnect Stampede Protection:** Cache the latest ~200 `seq` balls per match in a Redis list/stream so tens of thousands of reconnecting clients replay from memory rather than hitting SQLite/Postgres.
3. **Single-Writer Commentary:** Commentary and innings summaries are generated once per ball/innings by the ingest worker and fanned out to all subscribers, keeping LLM cost `O(1)` per ball rather than `O(N)` per fan.
