/**
 * Compute exact cricket scorecard & grounded stats from stored balls.
 */
export function computeScorecard(db, matchId, innings = null) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;

  const targetInnings = innings ?? match.current_innings ?? 1;
  const balls = db
    .prepare('SELECT * FROM balls WHERE match_id = ? AND innings = ? ORDER BY seq ASC')
    .all(matchId, targetInnings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let maxStartedOver = 0;

  const batsmenMap = new Map();
  const bowlersMap = new Map();
  const overRunsMap = new Map();

  for (const b of balls) {
    const ballTotal = b.runs + b.extras;
    runs += ballTotal;
    extras += b.extras;
    if (b.wicket) wickets += 1;
    if (b.is_legal) legalBalls += 1;
    if (b.over_num > maxStartedOver) maxStartedOver = b.over_num;

    // Over-by-over breakdown
    const ov = overRunsMap.get(b.over_num) || { over: b.over_num, runs: 0, wickets: 0, legalBalls: 0 };
    ov.runs += ballTotal;
    if (b.wicket) ov.wickets += 1;
    if (b.is_legal) ov.legalBalls += 1;
    overRunsMap.set(b.over_num, ov);

    // Batsman stats (legal balls or no-balls count as faced; wides do not)
    if (!batsmenMap.has(b.batsman)) {
      batsmenMap.set(b.batsman, { name: b.batsman, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
    }
    const bat = batsmenMap.get(b.batsman);
    bat.runs += b.runs;
    if (b.extra_type !== 'wide') bat.balls += 1;
    if (b.runs === 4) bat.fours += 1;
    if (b.runs === 6) bat.sixes += 1;
    if (b.wicket) bat.out = true;

    // Bowler stats
    if (!bowlersMap.has(b.bowler)) {
      bowlersMap.set(b.bowler, { name: b.bowler, runs: 0, legalBalls: 0, wickets: 0 });
    }
    const bowl = bowlersMap.get(b.bowler);
    bowl.runs += ballTotal;
    if (b.is_legal) bowl.legalBalls += 1;
    if (b.wicket) bowl.wickets += 1;
  }

  const completedOvers = Math.floor(legalBalls / 6);
  const remBalls = legalBalls % 6;
  const overs = `${completedOvers}.${remBalls}`;
  const runRate = legalBalls > 0 ? Number(((runs / legalBalls) * 6).toFixed(2)) : 0;

  // Momentum over last 12 balls (-100 bowling to +100 batting)
  const recent12 = balls.slice(-12);
  const recentRuns = recent12.reduce((sum, b) => sum + b.runs + b.extras, 0);
  const recentWickets = recent12.reduce((sum, b) => sum + (b.wicket ? 1 : 0), 0);
  const rawMomentum = recentRuns - recentWickets * 7;
  const momentum = Math.max(-100, Math.min(100, Math.round((rawMomentum / 24) * 100)));

  const batsmen = Array.from(batsmenMap.values())
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.runs - a.runs);

  const bowlers = Array.from(bowlersMap.values())
    .map((bw) => ({
      ...bw,
      overs: `${Math.floor(bw.legalBalls / 6)}.${bw.legalBalls % 6}`,
      economy: bw.legalBalls > 0 ? Number(((bw.runs / bw.legalBalls) * 6).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const overByOver = Array.from(overRunsMap.values()).sort((a, b) => a.over - b.over);

  // Determine the next over available for predictions:
  // If over `maxStartedOver` has < 6 legal balls, it's in progress (locked), so next predictable is maxStartedOver + 1.
  // If maxStartedOver === 0, over 1 hasn't started yet, so next predictable is 1.
  const currentOverObj = overRunsMap.get(maxStartedOver);
  const isCurrentOverComplete = currentOverObj ? currentOverObj.legalBalls >= 6 : true;
  const nextPredictableOver = maxStartedOver === 0 ? 1 : maxStartedOver + (isCurrentOverComplete ? 1 : 1);

  return {
    matchId,
    innings: targetInnings,
    battingTeam: targetInnings === 1 ? match.team_a : match.team_b,
    bowlingTeam: targetInnings === 1 ? match.team_b : match.team_a,
    runs,
    wickets,
    extras,
    legalBalls,
    overs,
    completedOvers,
    maxStartedOver,
    nextPredictableOver,
    runRate,
    momentum,
    totalBallsRecorded: balls.length,
    lastBall: balls.length ? formatBall(balls[balls.length - 1]) : null,
    batsmen,
    bowlers,
    overByOver,
  };
}

export function formatBall(row) {
  return {
    type: 'ball',
    id: row.id,
    matchId: row.match_id,
    seq: row.seq,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    isLegal: Boolean(row.is_legal),
    runs: row.runs,
    extras: row.extras,
    extraType: row.extra_type || null,
    wicket: Boolean(row.wicket),
    wicketType: row.wicket_type || null,
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    commentary: row.commentary || null,
    createdAt: row.created_at,
  };
}

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scoreBucket(predictedBucket, actualBucket) {
  if (predictedBucket === actualBucket) return 10;
  const order = ['0-5', '6-10', '11+'];
  const diff = Math.abs(order.indexOf(predictedBucket) - order.indexOf(actualBucket));
  return diff === 1 ? 3 : 0;
}
