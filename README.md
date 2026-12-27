# Krikbuzz Live

A real-time, mobile-friendly cricket match centre built for low-latency score updates, resilient WebSocket reconnects, live over predictions, moderated fan chat, and data-backed match Q&A.

**Deployment:** https://krikbuzz-live-tay1.onrender.com

## Highlights

- **Live Match Centre & Real Scores:** Streams a continuous simulated match (`demo`) at one delivery per second over WebSockets, alongside real-world international and league scorecards fetched from CricketData.org.
- **Zero-Loss Reconnects:** Each delivery carries a sequential counter (`seq`). If a client drops offline and reconnects with `since=<seq>`, missed deliveries are replayed in order before resuming live events.
- **Over-by-Over Predictions:** Signed-in fans can pick expected run brackets (`0-5`, `6-10`, `11+`) before an over begins. Picks lock once the first ball is bowled, settle automatically after the sixth legal delivery, and update a live standings board with consecutive-hit streaks.
- **Moderated Fan Lounge:** Match-scoped chat backed by a 5-messages-per-10-seconds sliding window and automated abuse filtering (`422` on blocked text).
- **Grounded Match Assistant:** Ball commentary runs asynchronously so it never delays score delivery. The Q&A endpoint computes exact batting, bowling, and team totals from stored deliveries before calling the language model, refusing questions outside the recorded data.
- **Offline & Accessibility Support:** Installable PWA shell with local scorecard caching, browser wicket alerts, Web Speech voice input, and keyboard/screen-reader labels.

## Running Locally

```bash
npm run install:all
npm run build
npm start
```

Visit `http://localhost:3001`.

### Optional Configuration (`server/.env`)

- `PORT` — HTTP/WebSocket port (defaults to `3001`)
- `JWT_SECRET` — secret used to sign Bearer tokens
- `SIMULATOR_INTERVAL_MS` — delivery interval in milliseconds (defaults to `1000`)
- `GEMINI_API_KEY` — enables Gemini for commentary, chat filtering, and Q&A
- `CRICAPI_KEY` — enables live international/league match cards
- `REDIS_URL` — enables cross-instance WebSocket broadcasting

### Multi-Instance Mode

```bash
docker compose up --build
```

Launches Redis alongside two backend containers (`3001` and `3002`) sharing match events over pub/sub.

## Verification

```bash
npm test
```

Executes the API contract suite, a 50-client WebSocket fan-out and replay test, and cross-instance/innings-summary integration checks.
