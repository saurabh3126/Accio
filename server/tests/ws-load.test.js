import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';

test('Realtime: 50 concurrent WebSocket clients receive ball within 1s and reconnect replays missed seqs in order', async () => {
  const ctx = createApp({ dbPath: ':memory:', startSimulator: false });
  await new Promise((resolve) => ctx.server.listen(0, resolve));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws?matchId=demo`;

  try {
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    const { token: adminToken } = await adminLoginRes.json();

    // Connect 50 concurrent WebSocket clients
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => {
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(wsUrl);
          ws._receivedBalls = [];
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') {
              ws._receivedBalls.push({ seq: msg.seq, receivedAt: Date.now() });
            }
          });
          ws.on('open', () => resolve(ws));
          ws.on('error', reject);
        });
      })
    );

    // Emit a live ball and measure fan-out latency across all 50 clients
    const sentAt = Date.now();
    await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: 6, batsman: 'Rohit Sharma', bowler: 'Mitchell Starc' }),
    });

    // Wait up to 1000ms for all 50 clients to receive seq 1
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 1000;
      const check = () => {
        const allGotIt = clients.every((c) => c._receivedBalls.some((b) => b.seq === 1));
        if (allGotIt) return resolve();
        if (Date.now() > deadline) return reject(new Error('Not all 50 clients received ball within 1s'));
        setTimeout(check, 15);
      };
      check();
    });

    for (const c of clients) {
      assert.ok(c._receivedBalls[0].receivedAt - sentAt < 1000);
      c.close();
    }

    // Emit 4 more balls (seq 2..5) while disconnected
    for (let i = 0; i < 4; i++) {
      await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ runs: 1 }),
      });
    }

    // Reconnect with since=1 -> must receive seq 2, 3, 4, 5 in exact order + catchup card
    const replayed = [];
    let gotCatchup = false;
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsUrl}&since=1`);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'catchup') gotCatchup = true;
        if (msg.type === 'ball') {
          replayed.push(msg.seq);
          if (replayed.length === 4) {
            ws.close();
            resolve();
          }
        }
      });
      ws.on('error', reject);
      setTimeout(() => reject(new Error('Reconnect replay timed out')), 1500);
    });

    assert.deepEqual(replayed, [2, 3, 4, 5]);
    assert.equal(gotCatchup, true);
  } finally {
    ctx.closeAll();
  }
});
