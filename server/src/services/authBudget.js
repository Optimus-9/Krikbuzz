// Global process-local guard: no reliance on spoofable forwarding headers.
export function createAuthBudget({ now = Date.now, perMinute = 120, maxActive = 4 } = {}) {
  const attempts = [];
  let active = 0;
  async function run(work) {
    const time = now();
    while (attempts.length && attempts[0] <= time - 60000) attempts.shift();
    if (active >= maxActive || attempts.length >= perMinute) {
      throw Object.assign(new Error('Authentication service busy. Try again shortly.'), { status: 429 });
    }
    attempts.push(time);
    active++;
    try { return await work(); } finally { active--; }
  }
  return { run };
}
