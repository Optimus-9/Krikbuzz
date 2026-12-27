import {
  applyDelivery,
  createInitialMatchState,
  generateDeliveryOutcome,
  reconstructCycleState,
  toPublicDelivery,
  toPublicMatchState,
} from '../engine/cricketEngine.js';
import { DEMO_MATCH_ID } from '../engine/matchData.js';

export const DEFAULT_SIMULATION_INTERVAL_MS = 2800;

/**
 * Serialized single-process cricket match simulator.
 *
 * Limitation: assumes a single active simulator process. Distributed leader
 * election is not implemented; the unique `{ m, s }` MongoDB index prevents
 * duplicate sequence insertion if two processes ever race.
 *
 * Never starts timers on import or construction. Call `recover()` after DB
 * readiness, then `start()`.
 */
export function createMatchSimulator({
  repository,
  matchId = DEMO_MATCH_ID,
  intervalMs = DEFAULT_SIMULATION_INTERVAL_MS,
  outcomeGenerator = generateDeliveryOutcome,
  now = () => Date.now(),
  logger = console,
} = {}) {
  if (!repository) {
    throw new Error('createMatchSimulator requires a delivery repository.');
  }

  let committedState = createInitialMatchState({ matchId });
  let recovered = false;
  let running = false;
  let timer = null;
  let inFlightPromise = null;
  const listeners = new Set();

  function emitDelivery(publicDelivery) {
    for (const listener of listeners) {
      try {
        listener(publicDelivery);
      } catch (err) {
        logger.error?.('[sim] Delivery listener error:', err?.message || err);
      }
    }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleNext() {
    clearTimer();
    if (!running) {
      return;
    }
    timer = setTimeout(async () => {
      timer = null;
      if (!running) {
        return;
      }
      try {
        await step();
      } catch (err) {
        logger.error?.('[sim] Tick failed:', err?.message || err);
      }
      if (running) {
        scheduleNext();
      }
    }, intervalMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  /**
   * Recovers durable head from the repository and reconstructs only the active cycle.
   */
  async function recover() {
    const latest = await repository.findLatest(matchId);

    if (!latest) {
      committedState = createInitialMatchState({ matchId });
      recovered = true;
      return committedState;
    }

    const cycleDeliveries = await repository.findByCycle(matchId, latest.cycle);
    committedState = reconstructCycleState(cycleDeliveries, { matchId });
    recovered = true;
    return committedState;
  }

  /**
   * Advances and persists exactly one delivery.
   * Serialized so overlapping simulation writes cannot occur.
   * On persistence failure, does not advance committed state or publish events,
   * and recovers the durable head before allowing subsequent ticks.
   */
  async function step(deterministicOutcome = undefined) {
    if (inFlightPromise) {
      throw new Error('Simulation step already in progress.');
    }

    const run = (async () => {
      const outcome =
        deterministicOutcome !== undefined
          ? deterministicOutcome
          : outcomeGenerator(committedState);

      const { nextState, delivery } = applyDelivery(committedState, outcome, now());

      let persisted;
      try {
        persisted = await repository.insert(delivery);
      } catch (insertErr) {
        logger.error?.(
          `[sim] Failed to persist delivery seq=${delivery.seq}: ${insertErr?.message || insertErr}. Recovering durable head.`
        );
        try {
          await recover();
        } catch (recoverErr) {
          logger.error?.(
            `[sim] Head recovery failed after write error: ${recoverErr?.message || recoverErr}`
          );
        }
        throw insertErr;
      }

      committedState = nextState;
      const publicDelivery = toPublicDelivery(persisted || delivery);
      emitDelivery(publicDelivery);
      return publicDelivery;
    })();

    inFlightPromise = run;
    try {
      return await run;
    } finally {
      inFlightPromise = null;
    }
  }

  async function start() {
    if (running) {
      return;
    }
    if (!recovered) {
      await recover();
    }
    running = true;
    logger.log?.(
      `[sim] Started match simulator (matchId=${matchId}, cycle=${committedState.cycle}, innings=${committedState.innings}, lastSeq=${committedState.lastSeq}, intervalMs=${intervalMs})`
    );
    scheduleNext();
  }

  async function stop() {
    running = false;
    clearTimer();
    if (inFlightPromise) {
      try {
        await inFlightPromise;
      } catch {
        // Error was already logged by the in-flight step.
      }
    }
  }

  function getRawState() {
    return committedState;
  }

  function getState() {
    return toPublicMatchState(committedState);
  }

  function isRunning() {
    return running;
  }

  function onDelivery(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('onDelivery listener must be a function.');
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    recover,
    step,
    start,
    stop,
    getRawState,
    getState,
    isRunning,
    onDelivery,
  };
}
