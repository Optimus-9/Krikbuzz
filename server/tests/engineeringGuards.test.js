import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createAuthBudget } from '../src/services/authBudget.js';
import { historyPages, sendHistory } from '../src/services/historyStream.js';

test('auth guard limits concurrent work, releases on error and expires its rolling window', async () => {
  let time = 0, release;
  const guard = createAuthBudget({ now: () => time, maxActive: 1, perMinute: 2 });
  const first = guard.run(() => new Promise(resolve => { release = resolve; }));
  await assert.rejects(guard.run(() => 1), { status: 429 });
  release('ok'); assert.equal(await first, 'ok');
  await assert.rejects(guard.run(() => { throw Error('failed'); }), /failed/);
  await assert.rejects(guard.run(() => 1), { status: 429 });
  time = 60000; assert.equal(await guard.run(() => 2), 2);
});

test('history reads bounded pages and preserves every sequence through the captured head', async () => {
  const calls = [], result = [];
  for await (const page of historyPages({
    since: 2, through: 9, pageSize: 3,
    readPage: async (after, through, limit) => {
      calls.push([after, through, limit]);
      return Array.from({ length: Math.min(limit, through - after) }, (_, i) => ({ seq: after + i + 1 }));
    },
  })) result.push(...page);
  assert.deepEqual(result.map(row => row.seq), [3,4,5,6,7,8,9]);
  assert.deepEqual(calls, [[2,9,3],[5,9,3],[8,9,3]]);
});

test('history rejects missing sequence and does not read after cancellation', async () => {
  const bad = historyPages({ since: 0, through: 3, readPage: async () => [{ seq: 2 }] });
  await assert.rejects(bad.next(), /Noncontiguous/);
  const controller = new AbortController();
  let calls = 0;
  const pages = historyPages({ since: 0, through: 2, pageSize: 1, signal: controller.signal,
    readPage: async () => { calls++; return [{ seq: 1 }]; } });
  await pages.next(); controller.abort();
  await assert.rejects(pages.next(), { name: 'AbortError' });
  assert.equal(calls, 1);
});

function response() {
  const res = new EventEmitter();
  res.parts = []; res.status = () => res; res.type = () => res;
  res.write = text => { res.parts.push(text); return true; };
  res.end = text => { res.parts.push(text); };
  res.destroy = () => { res.destroyed = true; res.emit('close'); };
  return res;
}

test('stream produces the existing JSON envelope including empty history', async () => {
  const res = response();
  await sendHistory(res, async function* () { yield [{ seq: 1 }]; yield [{ seq: 2 }]; });
  assert.deepEqual(JSON.parse(res.parts.join('')), { balls: [{ seq: 1 }, { seq: 2 }] });
  const empty = response();
  await sendHistory(empty, async function* () {});
  assert.deepEqual(JSON.parse(empty.parts.join('')), { balls: [] });
});

test('stream waits for drain and aborts on disconnect rather than reading more pages', async () => {
  const res = response();
  let read = 0;
  res.write = text => { res.parts.push(text); return false; };
  const pending = sendHistory(res, async function* () { read++; yield [{ seq: 1 }]; read++; yield [{ seq: 2 }]; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(read, 1);
  res.destroy();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(read, 1);
  assert.equal(res.listenerCount('drain'), 0);
});
