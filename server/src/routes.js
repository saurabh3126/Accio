import express from 'express';
import { requireAuth, requireAdmin } from './auth.js';
import { computeScorecard, formatBall } from './scorecard.js';
import { moderateChatMessage, answerMatchQuestion } from './ai.js';
import { ingestBall } from './simulator.js';
import { getRealMatchById } from './liveMatches.js';

async function ensureMatchExists(db, matchId) {
  let match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (match) return match;

  const real = await getRealMatchById(matchId);
  if (!real) return null;

  const teamA = real.teams?.[0] || 'Team A';
  const teamB = real.teams?.[1] || 'Team B';
  const totalOvers = real.matchType === 'odi' ? 50 : real.matchType === 'test' ? 90 : 20;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT OR IGNORE INTO matches (id, title, team_a, team_b, status, current_innings, total_overs, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(real.id, real.name, teamA, teamB, real.status || 'live', Math.max(1, real.score?.length || 1), totalOvers, now);

  return db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
}

const chatTimestamps = new Map();

function isChatRateLimited(userId) {
  const now = Date.now();
  const windowMs = 10_000;
  const maxMsgs = 5;
  const list = (chatTimestamps.get(userId) || []).filter((ts) => now - ts < windowMs);
  chatTimestamps.set(userId, list);
  return list.length >= maxMsgs;
}

function recordChatTimestamp(userId) {
  const list = chatTimestamps.get(userId) || [];
  list.push(Date.now());
  chatTimestamps.set(userId, list);
}

export function createMatchesRouter(db, hub) {
  const router = express.Router();

  router.get('/', (_req, res) => {
    const matches = db.prepare('SELECT * FROM matches ORDER BY created_at ASC').all();
    const enriched = matches.map((m) => ({
      ...m,
      scorecard: computeScorecard(db, m.id, m.current_innings),
    }));
    res.json({ matches: enriched });
  });

  router.get('/:id/balls', (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const since = req.query.since !== undefined ? Number(req.query.since) : -1;
    const rows = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, Number.isFinite(since) ? since : -1);

    res.json({
      balls: rows.map(formatBall),
      scorecard: computeScorecard(db, matchId),
    });
  });

  router.post('/:id/predictions', requireAuth, async (req, res) => {
    const matchId = req.params.id;
    const match = await ensureMatchExists(db, matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { innings, over, bucket } = req.body || {};
    const validBuckets = ['0-5', '6-10', '11+'];
    if (!validBuckets.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of: 0-5, 6-10, 11+' });
    }

    const targetInnings = Number(innings ?? match.current_innings ?? 1);
    const targetOver = Number(over);
    if (!Number.isInteger(targetOver) || targetOver < 1 || targetOver > match.total_overs) {
      return res.status(400).json({ error: `over must be an integer between 1 and ${match.total_overs}` });
    }

    const scorecard = computeScorecard(db, matchId, targetInnings);
    if (targetInnings < match.current_innings || targetOver <= scorecard.maxStartedOver) {
      return res.status(409).json({ error: `Over ${targetOver} has already started and predictions are locked` });
    }

    const existing = db
      .prepare('SELECT id FROM predictions WHERE user_id = ? AND match_id = ? AND innings = ? AND over_num = ?')
      .get(req.user.id, matchId, targetInnings, targetOver);
    if (existing) {
      return res.status(409).json({ error: 'You already submitted a prediction for this over' });
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        'INSERT INTO predictions (user_id, match_id, innings, over_num, bucket, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(req.user.id, matchId, targetInnings, targetOver, bucket, now);

    return res.status(201).json({
      prediction: {
        id: Number(info.lastInsertRowid),
        userId: req.user.id,
        matchId,
        innings: targetInnings,
        over: targetOver,
        bucket,
        settled: false,
        pointsAwarded: null,
      },
    });
  });

  router.get('/:id/leaderboard', (req, res) => {
    const matchId = req.params.id;
    const rows = db
      .prepare(
        `SELECT u.id AS userId, u.name,
                COALESCE(SUM(p.points_awarded), 0) AS points,
                COUNT(p.id) AS predictionsCount,
                SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END) AS exactHits
         FROM users u
         LEFT JOIN predictions p ON p.user_id = u.id AND p.match_id = ?
         GROUP BY u.id
         HAVING predictionsCount > 0
         ORDER BY points DESC, exactHits DESC, u.name ASC`
      )
      .all(matchId);

    const settledPreds = db
      .prepare('SELECT user_id, points_awarded FROM predictions WHERE match_id = ? AND settled = 1 ORDER BY id DESC')
      .all(matchId);
    const streakMap = new Map();
    const endedSet = new Set();
    for (const p of settledPreds) {
      if (endedSet.has(p.user_id)) continue;
      if (p.points_awarded > 0) {
        streakMap.set(p.user_id, (streakMap.get(p.user_id) || 0) + 1);
      } else {
        endedSet.add(p.user_id);
      }
    }

    const enriched = rows.map((r) => ({
      ...r,
      streak: streakMap.get(r.userId) || 0,
    }));

    res.json({ leaderboard: enriched });
  });

  router.get('/:id/chat', (req, res) => {
    const matchId = req.params.id;
    const rows = db
      .prepare('SELECT id, match_id AS matchId, user_id AS userId, user_name AS userName, text, created_at AS createdAt FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT 50')
      .all(matchId);
    res.json({ messages: rows.reverse() });
  });

  router.post('/:id/chat', requireAuth, async (req, res) => {
    const matchId = req.params.id;
    const match = await ensureMatchExists(db, matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (isChatRateLimited(req.user.id)) {
      return res.status(429).json({ error: 'Rate limit exceeded: max 5 messages per 10 seconds' });
    }

    const { text } = req.body || {};
    const trimmed = String(text || '').trim();
    if (!trimmed) {
      return res.status(400).json({ error: 'text is required' });
    }

    const mod = await moderateChatMessage(trimmed);
    if (!mod.allowed) {
      return res.status(422).json({ error: mod.reason || 'Message blocked by moderation' });
    }

    recordChatTimestamp(req.user.id);

    const now = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO chat_messages (match_id, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(matchId, req.user.id, req.user.name, trimmed, now);

    const msg = {
      type: 'chat',
      id: Number(info.lastInsertRowid),
      matchId,
      userId: req.user.id,
      userName: req.user.name,
      text: trimmed,
      createdAt: now,
    };
    hub.broadcast(matchId, msg);
    return res.status(201).json({ message: msg });
  });

  router.post('/:id/ask', async (req, res) => {
    const matchId = req.params.id;
    const { question } = req.body || {};
    if (!question || !String(question).trim()) {
      return res.status(400).json({ error: 'question is required' });
    }
    const answer = await answerMatchQuestion(db, matchId, String(question));
    return res.json({ answer });
  });

  router.post('/:id/simulate', requireAuth, requireAdmin, (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const result = ingestBall(db, hub, matchId, req.body || null);
    return res.status(201).json(result);
  });

  return router;
}

