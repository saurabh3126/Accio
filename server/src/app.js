import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { initDatabase } from './db.js';
import { createAuthRouter } from './auth.js';
import { createMatchesRouter } from './routes.js';
import { createRealtimeHub } from './realtime.js';
import { startDemoSimulator } from './simulator.js';
import { getRealLiveMatches } from './liveMatches.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Create the Express app, HTTP server, WebSocket hub, and optional demo simulator.
 */
export function createApp(options = {}) {
  const dbPath = options.dbPath ?? process.env.DB_PATH ?? './data/krikbuzz.db';
  const startSimulator = options.startSimulator ?? true;
  const simulatorIntervalMs = options.simulatorIntervalMs ?? Number(process.env.SIMULATOR_INTERVAL_MS || 2500);

  const db = initDatabase(dbPath);
  const app = express();
  const server = http.createServer(app);
  const hub = createRealtimeHub(server, db);

  app.use(cors());
  app.use(express.json());

  // Required contract: GET /api/health
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Real-world live cricket scores (powered by CricAPI when CRICAPI_KEY is set)
  app.get('/api/live-matches', async (_req, res) => {
    const data = await getRealLiveMatches();
    res.json(data);
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/matches', createMatchesRouter(db, hub));

  // Serve built frontend static files if present
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  let stopSimulator = () => {};
  if (startSimulator) {
    stopSimulator = startDemoSimulator(db, hub, simulatorIntervalMs);
  }

  function closeAll() {
    stopSimulator();
    hub.close();
    server.close();
    db.close();
  }

  return { app, server, db, hub, closeAll };
}
