import { computeScorecard, formatBall, getBucketForRuns, scoreBucket } from './scorecard.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';

const IND_LINEUP = [
  'Rohit Sharma',
  'Yashasvi Jaiswal',
  'Virat Kohli',
  'Suryakumar Yadav',
  'Rishabh Pant',
  'Hardik Pandya',
  'Ravindra Jadeja',
  'Axar Patel',
  'Kuldeep Yadav',
  'Jasprit Bumrah',
  'Arshdeep Singh',
];

const AUS_LINEUP = [
  'Travis Head',
  'Mitchell Marsh',
  'Steve Smith',
  'Glenn Maxwell',
  'Marcus Stoinis',
  'Tim David',
  'Matthew Wade',
  'Pat Cummins',
  'Mitchell Starc',
  'Adam Zampa',
  'Josh Hazlewood',
];

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

function pickRandomOutcome() {
  const r = Math.random();
  if (r < 0.30) return { runs: 0, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.62) return { runs: 1, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.72) return { runs: 2, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.84) return { runs: 4, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.91) return { runs: 6, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.94) return { runs: 0, extras: 1, extraType: 'wide', isLegal: false, wicket: false };
  if (r < 0.96) return { runs: 1, extras: 1, extraType: 'noball', isLegal: false, wicket: false };
  return {
    runs: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: true,
    wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
  };
}

/**
 * Persist a ball with monotonically increasing seq, broadcast immediately,
 * settle predictions on over completion, and generate AI commentary asynchronously.
 */
export function ingestBall(db, hub, matchId, customBall = null) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) throw new Error(`Match ${matchId} not found`);

  const innings = customBall?.innings ?? match.current_innings ?? 1;
  const scorecardBefore = computeScorecard(db, matchId, innings);

  const battingLineup = innings === 1 ? IND_LINEUP : AUS_LINEUP;
  const bowlingLineup = innings === 1 ? AUS_LINEUP : IND_LINEUP;

  const legalBallsBefore = scorecardBefore.legalBalls;
  const overNum = customBall?.over ?? Math.floor(legalBallsBefore / 6) + 1;
  const outcome = customBall
    ? {
        runs: customBall.runs ?? 0,
        extras: customBall.extras ?? 0,
        extraType: customBall.extraType ?? null,
        isLegal: customBall.isLegal ?? true,
        wicket: Boolean(customBall.wicket),
        wicketType: customBall.wicketType ?? null,
      }
    : pickRandomOutcome();

  const ballInOver = (legalBallsBefore % 6) + (outcome.isLegal ? 1 : 0) || 1;
  const strikerIdx = Math.min(scorecardBefore.wickets, battingLineup.length - 1);
  const nonStrikerIdx = Math.min(scorecardBefore.wickets + 1, battingLineup.length - 1);
  const bowlerIdx = (overNum - 1) % 5 + 6; // rotate among 5 bowlers

  const batsman = customBall?.batsman || battingLineup[strikerIdx];
  const nonStriker = customBall?.nonStriker || battingLineup[nonStrikerIdx];
  const bowler = customBall?.bowler || bowlingLineup[bowlerIdx];

  const maxSeqRow = db.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM balls WHERE match_id = ?').get(matchId);
  const seq = (maxSeqRow?.maxSeq ?? 0) + 1;
  const now = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO balls (
        match_id, seq, innings, over_num, ball_in_over, is_legal,
        runs, extras, extra_type, wicket, wicket_type,
        batsman, non_striker, bowler, commentary, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      matchId,
      seq,
      innings,
      overNum,
      ballInOver,
      outcome.isLegal ? 1 : 0,
      outcome.runs,
      outcome.extras,
      outcome.extraType,
      outcome.wicket ? 1 : 0,
      outcome.wicketType || null,
      batsman,
      nonStriker,
      bowler,
      customBall?.commentary || null,
      now
    );

  const insertedRow = db.prepare('SELECT * FROM balls WHERE id = ?').get(info.lastInsertRowid);
  const formattedBall = formatBall(insertedRow);
  const scorecardAfter = computeScorecard(db, matchId, innings);

  // 1. Broadcast immediately (<50ms) — never blocked by AI
  hub.broadcast(matchId, {
    ...formattedBall,
    scorecard: scorecardAfter,
  });

  // 2. Check if this over just completed (6 legal balls) → settle predictions
  const overObj = scorecardAfter.overByOver.find((o) => o.over === overNum);
  if (outcome.isLegal && overObj && overObj.legalBalls === 6) {
    const actualBucket = getBucketForRuns(overObj.runs);
    const pending = db
      .prepare('SELECT id, bucket FROM predictions WHERE match_id = ? AND innings = ? AND over_num = ? AND settled = 0')
      .all(matchId, innings, overNum);

    const updateStmt = db.prepare('UPDATE predictions SET points_awarded = ?, settled = 1 WHERE id = ?');
    for (const p of pending) {
      updateStmt.run(scoreBucket(p.bucket, actualBucket), p.id);
    }

    hub.broadcast(matchId, {
      type: 'leaderboard_update',
      matchId,
      innings,
      settledOver: overNum,
      actualRuns: overObj.runs,
      actualBucket,
    });
  }

  // 3. Check innings completion (10 wickets or all overs bowled)
  const inningsEnded = scorecardAfter.wickets >= 10 || scorecardAfter.completedOvers >= match.total_overs;
  if (inningsEnded) {
    generateInningsSummary(scorecardAfter)
      .then((highlights) => {
        hub.broadcast(matchId, {
          type: 'innings_summary',
          matchId,
          innings,
          highlights,
        });
      })
      .catch(() => {});

    if (innings === 1) {
      db.prepare('UPDATE matches SET current_innings = 2 WHERE id = ?').run(matchId);
    } else if (matchId === 'demo') {
      // Loop demo match forever: reset to innings 1 for the next cycle
      db.prepare('DELETE FROM balls WHERE match_id = ?').run('demo');
      db.prepare('DELETE FROM predictions WHERE match_id = ?').run('demo');
      db.prepare('UPDATE matches SET current_innings = 1 WHERE id = ?').run('demo');
    }
  }

  // 4. Generate AI commentary asynchronously without blocking live feed
  if (!formattedBall.commentary) {
    generateBallCommentary(formattedBall)
      .then((commentary) => {
        db.prepare('UPDATE balls SET commentary = ? WHERE id = ?').run(commentary, formattedBall.id);
        hub.broadcast(matchId, {
          type: 'commentary_update',
          matchId,
          seq: formattedBall.seq,
          commentary,
        });
      })
      .catch(() => {});
  }

  return { ball: formattedBall, scorecard: scorecardAfter };
}

export function startDemoSimulator(db, hub, intervalMs = Number(process.env.SIMULATOR_INTERVAL_MS || 2500)) {
  // Seed 1 initial ball if demo has none so first-time visitors see live data right away
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ?').get('demo');
  if ((countRow?.cnt ?? 0) === 0) {
    ingestBall(db, hub, 'demo');
  }

  const timer = setInterval(() => {
    try {
      ingestBall(db, hub, 'demo');
    } catch (err) {
      console.error('Simulator tick error:', err.message);
    }
  }, Math.min(intervalMs, 2900));

  return () => clearInterval(timer);
}
