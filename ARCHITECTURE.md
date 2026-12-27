# System Architecture

Krikbuzz Live combines a React single-page client with a Node.js backend that serves REST endpoints, manages WebSocket rooms, and persists match state in SQLite.

## Component Layout

```text
React PWA (client/)
   │  HTTPS REST + WebSocket (/ws?matchId=<id>&since=<seq>)
   ▼
Express & ws Server (server/src/)
   ├── auth.js         JWT issuance, bcrypt hashing, role middleware
   ├── simulator.js    1-ball/sec match engine & over settlement
   ├── scorecard.js    Legal-ball over math, run rate, win probability
   ├── realtime.js     Room fan-out, replay queue, Redis pub/sub bridge
   ├── routes.js       Predictions, rate-limited chat, Q&A, admin controls
   ├── ai.js           Async commentary, moderation, grounded stats Q&A
   └── liveMatches.js  Cached CricketData.org client with backoff
```

## Storage Schema

- **`users`**: Account credentials (`email`, `password_hash`, `name`) and server-controlled `role` (`fan` or `admin`).
- **`matches`**: Active match metadata (`demo` seeded on startup; external matches registered on first interaction).
- **`balls`**: Ordered deliveries indexed by `(match_id, seq)` with runs, extras, legal-ball flag, wicket details, and commentary.
- **`predictions`**: User over picks constrained by `UNIQUE(user_id, match_id, innings, over_num)` so duplicate entries are rejected at the database level.
- **`chat_messages`**: Persisted fan messages per match.

## Ordered Catch-Up Flow

When a browser reconnects with `since=<lastSeq>`:
1. The socket starts in replay mode with an in-memory buffer.
2. Any live deliveries arriving during the database read are appended to that buffer rather than sent immediately.
3. Missed rows (`seq > since`) are streamed in ascending order, followed by a brief summary if four or more balls were missed.
4. Once caught up, the buffer drains while skipping any `seq` already transmitted.

## Keeping AI Output Grounded

- **Non-blocking commentary:** Deliveries are saved and broadcast first; commentary is generated afterward in the background and pushed as a separate update frame.
- **Stats-first Q&A:** Rather than letting a model guess numbers from raw text, `computeScorecard()` calculates exact totals, strike rates, and bowling figures in code, then passes only that JSON snapshot to the model.
- **Rate & abuse controls:** Chat requests pass a per-user 10-second sliding window (`429` when exceeded) and a toxicity check (`422` when flagged).

## Horizontal Scaling Notes

Running behind a load balancer requires sharing match events across Node processes. Setting `REDIS_URL` switches `realtime.js` to publish and subscribe on `match:<id>:events`, allowing any connected client to receive broadcasts regardless of which instance holds its socket. At higher fan counts, caching the most recent 200 deliveries per match in Redis avoids repeated database reads during mass reconnects.
