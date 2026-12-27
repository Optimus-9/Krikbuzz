// Transport-independent ordered replay. All sequence numbers refer to durable balls.
// A session is registered before the first asynchronous database read.
export function createReplaySession({ since, readPage, sendReplay, sendLive, close, pageSize = 256, maxPending = 4096 }) {
  let lastSeq = since;
  let phase = 'replay';
  let started = false;
  const pending = new Map();

  function dispose() {
    phase = 'closed';
    pending.clear();
  }

  function fail(reason) {
    if (phase === 'closed') return;
    dispose();
    close(reason);
  }

  function acceptLive(ball, encoded) {
    if (phase === 'closed' || ball.seq <= lastSeq) return;
    if (phase === 'replay') {
      pending.set(ball.seq, { ball, encoded });
      if (pending.size > maxPending) fail('Replay buffer limit');
      return;
    }
    if (ball.seq !== lastSeq + 1) {
      fail('Sequence gap; reconnect');
      return;
    }
    try {
      sendLive(ball, encoded);
      lastSeq = ball.seq;
    } catch {
      fail('Live transport failed');
    }
  }

  async function replay(through) {
    if (started || phase === 'closed') return;
    started = true;
    try {
      if (!Number.isSafeInteger(through) || through < since) throw new Error('Invalid replay boundary');
      while (phase === 'replay' && lastSeq < through) {
        const page = await readPage(lastSeq, through, pageSize);
        if (phase === 'closed') return;
        if (!page.length) throw new Error('Missing persisted sequence');
        for (const ball of page) {
          if (phase === 'closed') return;
          if (ball.seq !== lastSeq + 1 || ball.seq > through) throw new Error('Invalid replay order');
          await sendReplay(ball);
          if (phase === 'closed') return;
          lastSeq = ball.seq;
        }
      }
      if (phase === 'closed') return;
      // No await in the final drain: live events cannot interleave with this turn.
      const buffered = [...pending.values()].sort((a, b) => a.ball.seq - b.ball.seq);
      pending.clear();
      phase = 'live';
      for (const { ball, encoded } of buffered) acceptLive(ball, encoded);
    } catch {
      fail('Replay failed; reconnect');
    }
  }

  return { replay, acceptLive, dispose, isLive: () => phase === 'live', getLastSeq: () => lastSeq };
}
