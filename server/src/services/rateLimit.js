// Sliding window per identity; bounded map to prevent unbounded memory growth.
export function createRateLimit({ limit, windowMs, now = Date.now, maxKeys = 10000 }) {
  const buckets = new Map();
  return function take(key) {
    const time = now();
    if (!buckets.has(key) && buckets.size >= maxKeys) {
      for (const [k, times] of buckets) if (times.at(-1) <= time - windowMs) buckets.delete(k);
      if (buckets.size >= maxKeys) return false;
    }
    const recent = (buckets.get(key) || []).filter(ts => ts > time - windowMs);
    if (recent.length >= limit) { buckets.set(key, recent); return false; }
    recent.push(time); buckets.set(key, recent); return true;
  };
}
export function httpError(status, message) { return Object.assign(new Error(message), { status }); }
