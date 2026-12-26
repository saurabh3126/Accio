import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

async function startTestServer() {
  const ctx = createApp({ dbPath: ':memory:', startSimulator: false });
  await new Promise((resolve) => ctx.server.listen(0, resolve));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return { ...ctx, baseUrl, port };
}

test('Contract: health, auth, roles, balls replay, predictions, chat moderation, ask AI, and admin simulate', async () => {
  const { baseUrl, closeAll } = await startTestServer();
  try {
    // 1. Health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok' });

    // 2. Signup (fan role enforced) & Login (seeded admin)
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rohit@example.com', password: 'password123', name: 'Rohit Fan', role: 'admin' }),
    });
    assert.equal(signupRes.status, 201);
    const signupData = await signupRes.json();
    assert.ok(signupData.token);
    assert.equal(signupData.user.role, 'fan'); // Server ignores client-supplied role

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminData = await adminLoginRes.json();
    assert.equal(adminData.user.role, 'admin');

    // 3. Simulate endpoint is admin-only
    const fanSimRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
      body: JSON.stringify({ runs: 4, batsman: 'Virat Kohli', bowler: 'Pat Cummins' }),
    });
    assert.equal(fanSimRes.status, 403);

    // 4. Predictions: submit for over 1 BEFORE over 1 starts
    const predRes = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(predRes.status, 201);

    // Duplicate prediction rejected
    const dupPredRes = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    assert.equal(dupPredRes.status, 409);

    // 5. Admin simulates 6 legal balls (8 runs total -> bucket '6-10' -> 10 points!)
    const ballRuns = [1, 4, 0, 2, 1, 0];
    for (const r of ballRuns) {
      const simRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminData.token}` },
        body: JSON.stringify({ runs: r, batsman: 'Virat Kohli', bowler: 'Pat Cummins' }),
      });
      assert.equal(simRes.status, 201);
    }

    // Locked over prediction rejected
    const lockedPredRes = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(lockedPredRes.status, 409);

    // Leaderboard reflects 10 points for exact match
    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    assert.equal(lbRes.status, 200);
    const lbData = await lbRes.json();
    assert.equal(lbData.leaderboard[0].points, 10);

    // 6. Balls replay endpoint (since=3 returns seq 4, 5, 6)
    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=3`);
    assert.equal(ballsRes.status, 200);
    const ballsData = await ballsRes.json();
    assert.deepEqual(
      ballsData.balls.map((b) => b.seq),
      [4, 5, 6]
    );

    // 7. Chat moderation (422) and rate limiting (429 after 5 messages in 10s)
    const abuseRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
      body: JSON.stringify({ text: 'you are an idiot moron' }),
    });
    assert.equal(abuseRes.status, 422);

    for (let i = 0; i < 5; i++) {
      const okChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
        body: JSON.stringify({ text: `Go India! #${i}` }),
      });
      assert.equal(okChat.status, 201);
    }
    const rateLimitedChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signupData.token}` },
      body: JSON.stringify({ text: '6th message too fast' }),
    });
    assert.equal(rateLimitedChat.status, 429);

    // 8. Grounded Ask AI & Refusal
    const askTop = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(askTop.status, 200);
    const askTopData = await askTop.json();
    assert.match(askTopData.answer, /Virat Kohli/i);
    assert.match(askTopData.answer, /8/);

    const askUnknown = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the weather and pitch moisture today?' }),
    });
    assert.equal(askUnknown.status, 200);
    const askUnknownData = await askUnknown.json();
    assert.match(askUnknownData.answer, /cannot answer/i);
  } finally {
    closeAll();
  }
});
