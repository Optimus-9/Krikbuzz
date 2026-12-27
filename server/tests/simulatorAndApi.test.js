import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createMatchSimulator } from '../src/services/matchSimulator.js';

/**
 * In-memory mocked persistence repository for isolated tests.
 * NOTE: These tests verify simulator and API logic against mocked persistence,
 * NOT a live MongoDB Atlas instance.
 */
function createMockRepository(initialDeliveries = []) {
  const store = [...initialDeliveries];
  let failNextInsert = null;
  let recoverCount = 0;

  return {
    store,
    setFailNextInsert(err) {
      failNextInsert = err;
    },
    getRecoverCount() {
      return recoverCount;
    },
    async findLatest(matchId) {
      recoverCount += 1;
      const matches = store.filter((d) => d.matchId === matchId).sort((a, b) => b.seq - a.seq);
      return matches[0] || null;
    },
    async findByCycle(matchId, cycle) {
      return store
        .filter((d) => d.matchId === matchId && d.cycle === cycle)
        .sort((a, b) => a.seq - b.seq);
    },
    async findSince(matchId, since = 0) {
      return store
        .filter((d) => d.matchId === matchId && d.seq > since)
        .sort((a, b) => a.seq - b.seq);
    },
    async insert(delivery) {
      if (failNextInsert) {
        const err = failNextInsert;
        failNextInsert = null;
        throw err;
      }
      const duplicate = store.find(
        (d) => d.matchId === delivery.matchId && d.seq === delivery.seq
      );
      if (duplicate) {
        const dupErr = new Error('E11000 duplicate key error');
        dupErr.code = 11000;
        throw dupErr;
      }
      const saved = structuredClone(delivery);
      store.push(saved);
      return saved;
    },
  };
}

async function startTestServer(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
      });
    });
    server.on('error', reject);
  });
}

async function closeTestServer(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('matchSimulator (mocked persistence)', () => {
  it('persists deliveries before advancing state and emitting events', async () => {
    const repo = createMockRepository();
    const sim = createMatchSimulator({
      repository: repo,
      now: () => 1700000000000,
      logger: { log() {}, error() {} },
    });

    const events = [];
    sim.onDelivery((ball) => {
      // At emission time, delivery must already be persisted and state advanced.
      assert.equal(repo.store.length, ball.seq);
      assert.equal(sim.getState().lastSeq, ball.seq);
      events.push(ball);
    });

    await sim.recover();
    const first = await sim.step({ outcome: '4' });
    const second = await sim.step({ outcome: 'WD' });

    assert.equal(events.length, 2);
    assert.equal(first.seq, 1);
    assert.equal(first.isFirstAttemptInOver, true);
    assert.equal(second.seq, 2);
    assert.equal(second.isFirstAttemptInOver, false);
    assert.equal(sim.getState().scoreboard.runs, 5);
    assert.equal(sim.getState().scoreboard.legalBalls, 1);
  });

  it('does not publish or advance committed state when persistence fails', async () => {
    const repo = createMockRepository();
    const sim = createMatchSimulator({
      repository: repo,
      logger: { log() {}, error() {} },
    });

    const events = [];
    sim.onDelivery((ball) => events.push(ball));

    await sim.recover();
    await sim.step({ outcome: '6' });
    assert.equal(events.length, 1);
    assert.equal(sim.getState().lastSeq, 1);
    assert.equal(sim.getState().scoreboard.runs, 6);

    const recoversBefore = repo.getRecoverCount();
    repo.setFailNextInsert(new Error('Simulated Atlas write failure'));

    await assert.rejects(() => sim.step({ outcome: '4' }), /Simulated Atlas write failure/);

    assert.equal(events.length, 1);
    assert.equal(repo.store.length, 1);
    assert.equal(sim.getState().lastSeq, 1);
    assert.equal(sim.getState().scoreboard.runs, 6);
    assert.equal(repo.getRecoverCount(), recoversBefore + 1);
  });

  it('recovers durable state on restart and continues sequence cleanly', async () => {
    const repo = createMockRepository();
    const firstSim = createMatchSimulator({
      repository: repo,
      logger: { log() {}, error() {} },
    });

    await firstSim.recover();
    await firstSim.step({ outcome: '1' });
    await firstSim.step({ outcome: '4' });
    await firstSim.stop();

    const restartedSim = createMatchSimulator({
      repository: repo,
      logger: { log() {}, error() {} },
    });
    await restartedSim.recover();

    assert.equal(restartedSim.getState().lastSeq, 2);
    assert.equal(restartedSim.getState().scoreboard.runs, 5);

    const next = await restartedSim.step({ outcome: '6' });
    assert.equal(next.seq, 3);
    assert.equal(restartedSim.getState().scoreboard.runs, 11);
  });
});

describe('Matches API (mocked persistence)', () => {
  it('returns demo match state and ordered balls with since filtering and validation', async () => {
    const repo = createMockRepository();
    const sim = createMatchSimulator({
      repository: repo,
      logger: { log() {}, error() {} },
    });
    await sim.recover();
    await sim.step({ outcome: '2' });
    await sim.step({ outcome: '4' });
    await sim.step({ outcome: 'W' });

    const app = createApp({
      serveClient: false,
      getHealthStatus: () => ({ ready: true, state: 'connected', error: null }),
      getMatchState: () => sim.getState(),
      getBallsSince: (matchId, since) => repo.findSince(matchId, since),
    });

    const { server, baseUrl } = await startTestServer(app);
    try {
      // GET /api/matches
      const matchesRes = await fetch(`${baseUrl}/api/matches`);
      assert.equal(matchesRes.status, 200);
      const matchesBody = await matchesRes.json();
      assert.equal(matchesBody.matches.length, 1);
      assert.equal(matchesBody.matches[0].id, 'demo');
      assert.equal(matchesBody.matches[0].isSimulation, true);
      assert.equal(matchesBody.matches[0].lastSeq, 3);
      assert.equal(matchesBody.matches[0].scoreboard.runs, 6);
      assert.equal(matchesBody.matches[0].scoreboard.wickets, 1);
      assert.equal(matchesBody.matches[0].scoreboard.overs, '0.3');

      // Default omitted since -> 0
      const allRes = await fetch(`${baseUrl}/api/matches/demo/balls`);
      assert.equal(allRes.status, 200);
      const allBody = await allRes.json();
      assert.deepEqual(Object.keys(allBody), ['balls']);
      assert.deepEqual(allBody.balls.map((b) => b.seq), [1, 2, 3]);

      // Filtered since=1
      const filteredRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=1`);
      assert.equal(filteredRes.status, 200);
      const filteredBody = await filteredRes.json();
      assert.deepEqual(Object.keys(filteredBody), ['balls']);
      assert.deepEqual(filteredBody.balls.map((b) => b.seq), [2, 3]);

      // Unknown match -> 404
      const unknownRes = await fetch(`${baseUrl}/api/matches/unknown/balls?since=0`);
      assert.equal(unknownRes.status, 404);

      // Invalid since values -> 400
      for (const badSince of ['-1', '1.5', 'abc', '', '1e2', '9007199254740993']) {
        const badRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=${encodeURIComponent(badSince)}`);
        assert.equal(badRes.status, 400, `Expected 400 for since="${badSince}"`);
      }
    } finally {
      await closeTestServer(server);
    }
  });
});
