import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';

function createSharedPubSubBus() {
  const emitter = new EventEmitter();
  return {
    publish(channel, message) {
      emitter.emit('pmessage', channel, message);
    },
    subscribe(handler) {
      emitter.on('pmessage', handler);
    },
  };
}

test('G1: 2 server instances share live balls across pub/sub to clients on instance 2', async () => {
  const sharedBus = createSharedPubSubBus();
  const inst1 = createApp({ dbPath: ':memory:', startSimulator: false, pubsub: sharedBus });
  const inst2 = createApp({ dbPath: ':memory:', startSimulator: false, pubsub: sharedBus });

  await new Promise((r) => inst1.server.listen(0, r));
  await new Promise((r) => inst2.server.listen(0, r));

  const port1 = inst1.server.address().port;
  const port2 = inst2.server.address().port;

  try {
    const loginRes = await fetch(`http://127.0.0.1:${port1}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    const { token } = await loginRes.json();

    const receivedOnInst2 = new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port2}/ws?matchId=demo`);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') {
          ws.close();
          resolve(msg);
        }
      });
      ws.on('open', async () => {
        await fetch(`http://127.0.0.1:${port1}/api/matches/demo/simulate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ runs: 6, batsman: 'Virat Kohli', bowler: 'Pat Cummins' }),
        });
      });
      ws.on('error', reject);
      setTimeout(() => reject(new Error('Cross-instance pub/sub timed out')), 1500);
    });

    const ball = await receivedOnInst2;
    assert.equal(ball.type, 'ball');
    assert.equal(ball.runs, 6);
    assert.equal(ball.batsman, 'Virat Kohli');
  } finally {
    inst1.closeAll();
    inst2.closeAll();
  }
});

test('G2: Innings end emits AI innings_summary with 3 grounded highlights over WebSocket', async () => {
  const ctx = createApp({ dbPath: ':memory:', startSimulator: false });
  await new Promise((r) => ctx.server.listen(0, r));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    const { token } = await loginRes.json();

    const summaryPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'innings_summary') {
          ws.close();
          resolve(msg);
        }
      });
      ws.on('open', async () => {
        for (let i = 0; i < 10; i++) {
          await fetch(`${baseUrl}/api/matches/demo/simulate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ runs: i === 0 ? 4 : 0, wicket: true, wicketType: 'bowled' }),
          });
        }
      });
      ws.on('error', reject);
      setTimeout(() => reject(new Error('innings_summary timed out')), 4000);
    });

    const summary = await summaryPromise;
    assert.equal(summary.type, 'innings_summary');
    assert.equal(summary.innings, 1);
    assert.equal(Array.isArray(summary.highlights), true);
    assert.equal(summary.highlights.length, 3);
  } finally {
    ctx.closeAll();
  }
});
