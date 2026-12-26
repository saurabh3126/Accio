import { WebSocketServer } from 'ws';
import Redis from 'ioredis';
import { formatBall } from './scorecard.js';
import { generateCatchupRecap } from './ai.js';

/**
 * WebSocket hub with ordered reconnect replay (since=<seq>) and optional Redis pub/sub (G1).
 */
export function createRealtimeHub(server, db, options = {}) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const matchRooms = new Map();

  let redisPub = null;
  let redisSub = null;
  const customPubSub = options.pubsub || null;

  if (customPubSub) {
    customPubSub.subscribe((channel, message) => {
      const matchId = channel.split(':')[1];
      localBroadcast(matchId, JSON.parse(message));
    });
  } else if (process.env.REDIS_URL) {
    try {
      redisPub = new Redis(process.env.REDIS_URL, { lazyConnect: true });
      redisSub = new Redis(process.env.REDIS_URL, { lazyConnect: true });
      redisPub.connect().catch(() => {});
      redisSub.connect().then(() => {
        redisSub.psubscribe('match:*:events').catch(() => {});
      }).catch(() => {});

      redisSub.on('pmessage', (_pattern, channel, message) => {
        const matchId = channel.split(':')[1];
        localBroadcast(matchId, JSON.parse(message));
      });
    } catch {
      redisPub = null;
      redisSub = null;
    }
  }

  function localBroadcast(matchId, payload) {
    const clients = matchRooms.get(matchId);
    if (!clients || clients.size === 0) return;

    const encoded = JSON.stringify(payload);
    for (const ws of clients) {
      if (ws.readyState !== 1) continue;

      if (ws._replaying) {
        ws._buffer.push(payload);
        continue;
      }

      if (payload.type === 'ball' && typeof payload.seq === 'number') {
        if (payload.seq <= ws._lastSentSeq) continue;
        ws._lastSentSeq = payload.seq;
      }
      ws.send(encoded);
    }
  }

  function broadcast(matchId, payload) {
    const channel = `match:${matchId}:events`;
    const encoded = JSON.stringify(payload);
    if (customPubSub) {
      customPubSub.publish(channel, encoded);
    } else if (redisPub && redisPub.status === 'ready') {
      redisPub.publish(channel, encoded).catch(() => {
        localBroadcast(matchId, payload);
      });
    } else {
      localBroadcast(matchId, payload);
    }
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const since = sinceParam !== null && sinceParam !== '' ? Number(sinceParam) : null;

    ws._matchId = matchId;
    ws._replaying = true;
    ws._buffer = [];
    ws._lastSentSeq = Number.isFinite(since) ? since : -1;

    if (!matchRooms.has(matchId)) {
      matchRooms.set(matchId, new Set());
    }
    matchRooms.get(matchId).add(ws);

    if (Number.isFinite(since)) {
      const missedRows = db
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
        .all(matchId, since);

      const formattedMissed = missedRows.map(formatBall);

      if (formattedMissed.length >= 4) {
        const recap = generateCatchupRecap(formattedMissed);
        if (recap) {
          ws.send(JSON.stringify({ type: 'catchup', ...recap }));
        }
      }

      for (const ball of formattedMissed) {
        if (ws.readyState !== 1) break;
        if (ball.seq > ws._lastSentSeq) {
          ws._lastSentSeq = ball.seq;
          ws.send(JSON.stringify(ball));
        }
      }
    }

    ws._replaying = false;
    while (ws._buffer.length > 0 && ws.readyState === 1) {
      const buffered = ws._buffer.shift();
      if (buffered.type === 'ball' && typeof buffered.seq === 'number') {
        if (buffered.seq <= ws._lastSentSeq) continue;
        ws._lastSentSeq = buffered.seq;
      }
      ws.send(JSON.stringify(buffered));
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'reaction' && typeof msg.emoji === 'string') {
          const allowedEmojis = ['🔥', '🏏', '😱', '👏', '💯'];
          if (allowedEmojis.includes(msg.emoji)) {
            broadcast(matchId, {
              type: 'reaction',
              emoji: msg.emoji,
              ts: Date.now(),
            });
          }
        }
      } catch {
      }
    });

    ws.on('close', () => {
      const set = matchRooms.get(matchId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) matchRooms.delete(matchId);
      }
    });
  });

  function close() {
    wss.close();
    if (redisPub) redisPub.disconnect();
    if (redisSub) redisSub.disconnect();
  }

  return { wss, broadcast, close };
}

