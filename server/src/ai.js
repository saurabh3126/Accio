import { computeScorecard } from './scorecard.js';
import { getRealMatchById } from './liveMatches.js';

const ABUSIVE_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|dick|cunt|slut|whore|motherfucker|madarchod|behenchod|chutiya|bhosdike|harami|kutta|idiot|moron|stupid\s+loser)\b/i,
  /\b(kill\s+yourself|kys|die\s+now|go\s+die)\b/i,
];

async function callLLM(systemPrompt, userPrompt, maxTokens = 140) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    if (process.env.GEMINI_API_KEY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0.3 },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }

    if (process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY) {
      const isGroq = Boolean(process.env.GROQ_API_KEY);
      const url = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
      const key = isGroq ? process.env.GROQ_API_KEY : process.env.OPENROUTER_API_KEY;
      const model = isGroq ? 'llama-3.3-70b-versatile' : 'meta-llama/llama-3.3-70b-instruct:free';

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.choices?.[0]?.message?.content?.trim() || null;
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateBallCommentary(ball) {
  const systemPrompt =
    'You are a crisp cricket commentator. Write ONE short, vivid sentence (max 22 words) describing ONLY the ball JSON provided. Never invent scores, match totals, or details not in the JSON.';
  const userPrompt = JSON.stringify({
    over: `${ball.over - 1}.${ball.ballInOver}`,
    batsman: ball.batsman,
    bowler: ball.bowler,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
  });

  const aiText = await callLLM(systemPrompt, userPrompt, 70);
  if (aiText) return aiText.replace(/\n+/g, ' ');

  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.wicket) {
    return `${overLabel}: OUT! ${ball.bowler} strikes — ${ball.batsman} departs (${ball.wicketType || 'caught'})!`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel}: Wide down the leg side by ${ball.bowler}, ${ball.extras} extra run added.`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel}: No-ball from ${ball.bowler}! ${ball.batsman} takes ${ball.runs} run${ball.runs === 1 ? '' : 's'} off it.`;
  }
  if (ball.runs === 6) {
    return `${overLabel}: MASSIVE SIX! ${ball.batsman} launches ${ball.bowler} cleanly over the ropes!`;
  }
  if (ball.runs === 4) {
    return `${overLabel}: Cracking FOUR! ${ball.batsman} finds the gap off ${ball.bowler}.`;
  }
  if (ball.runs === 0) {
    return `${overLabel}: Tight delivery from ${ball.bowler}, ${ball.batsman} defends for a dot ball.`;
  }
  return `${overLabel}: ${ball.batsman} works ${ball.bowler} away for ${ball.runs} run${ball.runs === 1 ? '' : 's'}.`;
}

export async function moderateChatMessage(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Empty message' };
  }
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { allowed: false, reason: 'Message blocked by AI moderation (abusive language)' };
    }
  }

  if (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY) {
    const verdict = await callLLM(
      'You are a strict chat moderator for a family-friendly cricket app. Reply ONLY with "ALLOW" or "BLOCK". Block hate speech, slurs, harassment, threats, or profanity.',
      `Message: "${trimmed}"`,
      10
    );
    if (verdict && verdict.toUpperCase().includes('BLOCK')) {
      return { allowed: false, reason: 'Message blocked by AI moderation' };
    }
  }

  return { allowed: true };
}

export async function answerMatchQuestion(db, matchId, question) {
  const q = String(question || '').trim();
  if (!q) {
    return 'Please ask a question about the match.';
  }

  const scorecard = computeScorecard(db, matchId);
  const realMatch = !scorecard || scorecard.totalBallsRecorded === 0 ? await getRealMatchById(matchId) : null;

  if (realMatch) {
    const scoreSummary = (realMatch.score || [])
      .map((s) => `${s.inning}: ${s.r}/${s.w} (${s.o} ov)`)
      .join(' | ');
    const aiReal = await callLLM(
      'You are "Ask the Match", a strictly grounded cricket stats assistant. Answer ONLY using the provided real-match JSON. Never invent player stats or numbers not present. If missing, say: "I cannot answer that from the available live match summary."',
      `Match JSON:\n${JSON.stringify(realMatch)}\n\nQuestion: ${q}`,
      140
    );
    if (aiReal) return aiReal;

    const lower = q.toLowerCase();
    if (/(score|status|result|who won|summary|overs|runs|wickets)/.test(lower)) {
      return `${realMatch.name}: ${scoreSummary || 'No innings score yet'}. Status: ${realMatch.status}.`;
    }
    if (/(venue|where|stadium)/.test(lower) && realMatch.venue) {
      return `${realMatch.name} is at ${realMatch.venue}.`;
    }
    return `I cannot answer that from the available live match summary for ${realMatch.name} (${realMatch.status}).`;
  }

  if (!scorecard) {
    return 'Match not found, so I cannot answer that question.';
  }

  if (scorecard.totalBallsRecorded === 0) {
    return 'No balls have been recorded in this match yet, so I cannot answer from match data.';
  }

  const contextPayload = {
    matchId: scorecard.matchId,
    innings: scorecard.innings,
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    extras: scorecard.extras,
    totalBallsRecorded: scorecard.totalBallsRecorded,
    topBatsmen: scorecard.batsmen.slice(0, 6),
    topBowlers: scorecard.bowlers.slice(0, 6),
    overByOver: scorecard.overByOver.slice(-10),
    lastBall: scorecard.lastBall
      ? {
          seq: scorecard.lastBall.seq,
          batsman: scorecard.lastBall.batsman,
          bowler: scorecard.lastBall.bowler,
          runs: scorecard.lastBall.runs,
          wicket: scorecard.lastBall.wicket,
        }
      : null,
  };

  const systemPrompt =
    'You are "Ask the Match", a strictly grounded cricket stats assistant. ' +
    'Answer ONLY using the exact JSON data provided. NEVER invent, estimate, or extrapolate any number, player, or event. ' +
    'If the question asks about anything not present in the JSON (e.g. weather, pitch report, umpires, future score, unrecorded players, or external trivia), ' +
    'explicitly refuse and say: "I cannot answer that from the recorded match data." Keep answers concise (1-2 sentences).';

  const aiAnswer = await callLLM(
    systemPrompt,
    `Match Data JSON:\n${JSON.stringify(contextPayload)}\n\nQuestion: ${q}`,
    160
  );
  if (aiAnswer) return aiAnswer;

  const lower = q.toLowerCase();

  if (/(top\s*scorer|most\s*runs|highest\s*runs|leading\s*run|best\s*batsman|who\s*scored\s*most)/.test(lower)) {
    const top = scorecard.batsmen[0];
    if (!top) return 'No batting data is recorded yet.';
    return `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} balls (SR ${top.strikeRate}, ${top.fours}x4, ${top.sixes}x6).`;
  }

  if (/(most\s*wickets|top\s*bowler|best\s*bowler|leading\s*wicket|who\s*took\s*wickets)/.test(lower)) {
    const topBowl = scorecard.bowlers[0];
    if (!topBowl) return 'No bowling data is recorded yet.';
    return `${topBowl.name} leads the bowling with ${topBowl.wickets} wicket${topBowl.wickets === 1 ? '' : 's'} in ${topBowl.overs} overs (econ ${topBowl.economy}).`;
  }

  if (/(score|total|runs|wickets|how\s*many\s*overs|overs\s*bowled)/.test(lower) && !/(weather|rain|pitch|umpire|crowd|stadium|predict|win)/.test(lower)) {
    return `${scorecard.battingTeam} are ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs (run rate ${scorecard.runRate}, extras ${scorecard.extras}).`;
  }

  if (/(run\s*rate|rr\b)/.test(lower)) {
    return `The current run rate is ${scorecard.runRate} runs per over (${scorecard.runs} runs in ${scorecard.overs} overs).`;
  }

  if (/(last\s*ball|previous\s*ball|latest\s*ball)/.test(lower) && scorecard.lastBall) {
    const lb = scorecard.lastBall;
    return `Last ball (seq ${lb.seq}): ${lb.bowler} to ${lb.batsman} — ${lb.wicket ? 'WICKET!' : `${lb.runs} run(s)`}.`;
  }

  if (/(extras|wide|no\s*ball)/.test(lower)) {
    return `Total extras conceded so far: ${scorecard.extras}.`;
  }

  for (const bat of scorecard.batsmen) {
    if (lower.includes(bat.name.toLowerCase()) || lower.includes(bat.name.split(' ').pop().toLowerCase())) {
      return `${bat.name} has scored ${bat.runs} runs off ${bat.balls} balls (SR ${bat.strikeRate}, ${bat.fours} fours, ${bat.sixes} sixes)${bat.out ? ' — out' : ' — not out'}.`;
    }
  }
  for (const bowl of scorecard.bowlers) {
    if (lower.includes(bowl.name.toLowerCase()) || lower.includes(bowl.name.split(' ').pop().toLowerCase())) {
      return `${bowl.name} has bowled ${bowl.overs} overs, taking ${bowl.wickets} wicket(s) for ${bowl.runs} runs (economy ${bowl.economy}).`;
    }
  }

  return 'I cannot answer that from the recorded match data. Try asking about the score, run rate, top scorer, top bowler, or a player in this match.';
}

export async function generateInningsSummary(scorecard) {
  const topBat = scorecard.batsmen[0];
  const topBowl = scorecard.bowlers[0];
  const fallback = [
    `${scorecard.battingTeam} finished on ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs (RR ${scorecard.runRate}).`,
    topBat
      ? `Top batter: ${topBat.name} with ${topBat.runs} (${topBat.balls}b, ${topBat.fours}x4, ${topBat.sixes}x6).`
      : 'No batting highlights recorded.',
    topBowl
      ? `Pick of the bowlers: ${topBowl.name} (${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} ov).`
      : 'No bowling highlights recorded.',
  ];

  const ai = await callLLM(
    'Summarize this cricket innings in exactly 3 short bullet points using ONLY the JSON stats. Return 3 lines starting with "- ".',
    JSON.stringify({
      team: scorecard.battingTeam,
      score: `${scorecard.runs}/${scorecard.wickets}`,
      overs: scorecard.overs,
      runRate: scorecard.runRate,
      topBat,
      topBowl,
    }),
    150
  );

  if (!ai) return fallback;
  const lines = ai
    .split('\n')
    .map((l) => l.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 3);
  return lines.length === 3 ? lines : fallback;
}

export function generateCatchupRecap(missedBalls) {
  if (!missedBalls || missedBalls.length === 0) return null;
  const runs = missedBalls.reduce((s, b) => s + b.runs + b.extras, 0);
  const wickets = missedBalls.filter((b) => b.wicket).length;
  const boundaries = missedBalls.filter((b) => b.runs === 4 || b.runs === 6).length;
  const first = missedBalls[0];
  const last = missedBalls[missedBalls.length - 1];

  return {
    missedCount: missedBalls.length,
    fromSeq: first.seq,
    toSeq: last.seq,
    bullets: [
      `You missed ${missedBalls.length} balls (seq ${first.seq}–${last.seq}): ${runs} runs scored with ${boundaries} boundar${boundaries === 1 ? 'y' : 'ies'}.`,
      wickets > 0
        ? `${wickets} wicket${wickets === 1 ? '' : 's'} fell while you were away!`
        : 'No wickets fell during this stretch — batters stayed in control.',
    ],
  };
}

