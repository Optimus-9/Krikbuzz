import { once } from 'node:events';

// Snapshot the committed head before iteration. Never truncate a successful response.
export async function* historyPages({ since, through, signal, readPage, toBall = row => row, pageSize = 256 }) {
  let after = since;
  while (after < through) {
    signal?.throwIfAborted();
    const rows = await readPage(after, through, pageSize);
    signal?.throwIfAborted();
    if (!rows.length || rows.length > pageSize) throw new Error('Incomplete history page');
    for (const row of rows) {
      if (row.seq !== after + 1 || row.seq > through) throw new Error('Noncontiguous history');
      after = row.seq;
    }
    yield rows.map(toBall);
  }
}

// Write one bounded page at a time and respect HTTP backpressure.
// Client disconnect cancels subsequent reads; a deadline bounds slow downloads.
export async function sendHistory(res, pagesFor, timeoutMs = 120000) {
  const controller = new AbortController();
  const { signal } = controller;
  const close = () => controller.abort();
  res.once('close', close);
  const timer = setTimeout(() => {
    controller.abort();
    if (!res.destroyed) res.destroy();
  }, timeoutMs);
  timer.unref?.();
  let started = false;
  let first = true;
  async function write(text) {
    signal.throwIfAborted();
    if (!res.write(text)) await once(res, 'drain', { signal });
  }
  try {
    for await (const page of pagesFor(signal)) {
      if (!started) {
        res.status(200).type('json');
        await write('{"balls":[');
        started = true;
      }
      if (page.length) {
        await write((first ? '' : ',') + page.map(ball => JSON.stringify(ball)).join(','));
        first = false;
      }
    }
    signal.throwIfAborted();
    if (!started) res.status(200).type('json').end('{"balls":[]}');
    else res.end(']}');
  } finally {
    clearTimeout(timer);
    res.off('close', close);
  }
}
