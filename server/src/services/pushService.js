import { createHash, createECDH } from 'node:crypto';

const error = (status, message) => Object.assign(new Error(message), { status });
const hash = endpoint => createHash('sha256').update(endpoint).digest('hex');
const keyBytes = value => typeof value === 'string' && value.length <= 100 && /^[A-Za-z0-9_-]+$/.test(value) ? Buffer.from(value, 'base64url') : Buffer.alloc(0);
const MAX_SUBSCRIPTIONS = 100, MAX_PER_USER = 3, MAX_QUEUE = 4, MAX_DAILY_SENDS = 3000;

// Only known browser push services: the application never makes requests to
// arbitrary URLs supplied by users. No redirects, private hosts, or custom ports.
export function validPushEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return false;
    const host = url.hostname;
    return (host === 'fcm.googleapis.com' && /^\/fcm\/send\/.+/.test(url.pathname)) ||
      (host === 'updates.push.services.mozilla.com' && /^\/wpush\/v[12]\/.+/.test(url.pathname)) ||
      ((host === 'web.push.apple.com' || host.endsWith('.push.apple.com')) && url.pathname.length > 1) ||
      (host.endsWith('.notify.windows.com') && url.pathname.length > 1);
  } catch { return false; }
}
export function validateSubscription(value) {
  if (!validPushEndpoint(value?.endpoint)) throw error(400, 'Unsupported browser push endpoint.');
  const p256dh = keyBytes(value.keys?.p256dh), auth = keyBytes(value.keys?.auth);
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) throw error(400, 'Invalid push subscription keys.');
  try { createECDH('prime256v1').setPublicKey(p256dh); } catch { throw error(400, 'Invalid push public key.'); }
  return { endpoint: value.endpoint, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } };
}

export function vapidConfig(env) {
  const publicKey = (env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (env.VAPID_SUBJECT || '').trim();
  if (!/^https:\/\/[^\s]+$|^mailto:[^\s@]+@[^\s@]+$/.test(subject) || keyBytes(publicKey).length !== 65 || keyBytes(privateKey).length !== 32) return null;
  try {
    const ecdh = createECDH('prime256v1'); ecdh.setPrivateKey(keyBytes(privateKey));
    if (!ecdh.getPublicKey().equals(keyBytes(publicKey))) return null;
  } catch { return null; }
  return { subject, publicKey, privateKey };
}

// Use the library only for standard Web Push encryption and VAPID signing.
// Native fetch gives us a hard deadline and forbids redirects.
export function createPushTransport(webpush, fetchImpl = globalThis.fetch) {
  return async (subscription, payload, options) => {
    const details = webpush.generateRequestDetails(subscription, payload, { TTL: options.TTL, vapidDetails: options.vapidDetails });
    if (details.endpoint !== subscription.endpoint || !validPushEndpoint(details.endpoint)) throw error(400, 'Invalid push destination.');
    const response = await fetchImpl(details.endpoint, { method: 'POST', headers: details.headers, body: details.body, redirect: 'error', signal: AbortSignal.timeout(options.timeout) });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) throw Object.assign(new Error('Push service rejected message.'), { statusCode: response.status });
  };
}

export function createPushService({ Subscription, simulator, vapid, sendNotification, now = Date.now, logger = console }) {
  const enabled = Boolean(vapid && sendNotification);
  let running = false, unsubscribe = null, inFlight = null, mutations = Promise.resolve();
  const queue = [], sendTimes = [];
  let offset = 0;
  const status = () => ({ enabled, publicKey: enabled ? vapid.publicKey : null });
  function serial(fn) { const work = mutations.then(fn); mutations = work.catch(() => {}); return work; }
  async function subscribe(user, value) {
    if (!enabled) throw error(503, 'Wicket push is not configured.');
    const subscription = validateSubscription(value);
    const id = hash(subscription.endpoint);
    return serial(async () => {
      const existing = await Subscription.findById(id).lean();
      const active = { expiresAt: { $gt: new Date(now()) } };
      if ((!existing || existing.expiresAt <= new Date(now())) && await Subscription.countDocuments(active) >= MAX_SUBSCRIPTIONS) throw error(429, 'Wicket alert capacity reached.');
      if ((!existing || existing.userId !== user.id || existing.expiresAt <= new Date(now())) && await Subscription.countDocuments({ ...active, userId: user.id }) >= MAX_PER_USER) throw error(429, 'Maximum three devices per fan.');
      await Subscription.updateOne({ _id: id }, { $set: { ...subscription, userId: user.id, expiresAt: new Date(now() + 45 * 86400000) } }, { upsert: true });
      return { subscribed: true };
    });
  }
  async function remove(user, value) {
    if (!validPushEndpoint(value?.endpoint)) throw error(400, 'Invalid push endpoint.');
    await serial(() => Subscription.deleteOne({ _id: hash(value.endpoint), userId: user.id }));
    return { subscribed: false };
  }
  function observe(ball) {
    if (!running || !ball.isWicket || ball.matchId !== 'demo') return;
    const item = { seq: ball.seq, title: 'Wicket! Krikbuzz Live', body: `${ball.striker.name} is out. ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs} overs).`, createdAt: now() };
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push(item); void pump();
  }
  async function pump() {
    if (!running || inFlight || !queue.length) return;
    const item = queue.shift();
    if (now() - item.createdAt > 60000) { void pump(); return; }
    inFlight = (async () => {
      while (sendTimes.length && sendTimes[0] <= now() - 86400000) sendTimes.shift();
      if (sendTimes.length >= MAX_DAILY_SENDS) return;
      let rows = await Subscription.find({ expiresAt: { $gt: new Date(now()) } }).sort({ _id: 1 }).limit(MAX_SUBSCRIPTIONS).lean();
      if (rows.length) { offset %= rows.length; rows = [...rows.slice(offset), ...rows.slice(0,offset)]; offset++; }
      const payload = JSON.stringify({ title: item.title, body: item.body, seq: item.seq });
      for (let i = 0; i < rows.length && running && now() - item.createdAt < 60000; i += 8) {
        const batch = rows.slice(i,i+Math.min(8, MAX_DAILY_SENDS - sendTimes.length));
        if (!batch.length) break;
        for (const row of batch) sendTimes.push(now());
        await Promise.allSettled(batch.map(async row => {
          try {
            const sub = validateSubscription(row);
            await sendNotification(sub, payload, { TTL: 60, timeout: 5000, vapidDetails: vapid });
          } catch (err) {
            if ([404,410].includes(err.statusCode) || err.status === 400) await Subscription.deleteOne({ _id: row._id });
            // Never log endpoints, keys or provider response bodies.
          }
        }));
      }
    })();
    try { await inFlight; } catch { logger.warn?.('[push] Wicket alert batch unavailable. Scores continue.'); }
    finally { inFlight = null; if (running && queue.length) void pump(); }
  }
  function start() { if (enabled && !running) { running = true; unsubscribe = simulator.onDelivery(observe); } }
  async function stop() { running = false; queue.length = 0; unsubscribe?.(); unsubscribe = null; if (inFlight) await inFlight.catch(() => {}); await mutations; }
  return { status, subscribe, remove, start, stop };
}
