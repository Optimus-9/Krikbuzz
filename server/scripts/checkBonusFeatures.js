// Read-only except for one real AI summary generation if the latest review is not cached.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
const base = new URL(process.argv[2] || 'http://localhost:5000');
const local = ['localhost','127.0.0.1','[::1]'].includes(base.hostname);
if (!local && !(base.origin === 'https://krikbuzz-2bj3.onrender.com' && process.argv.includes('--production'))) throw new Error('Use localhost or the exact Krikbuzz production origin with --production.');
const match = '/api/matches/demo';
async function request(path, body) {
  const response = await fetch(new URL(path,base), { method:body===undefined?'GET':'POST', redirect:'error', signal:AbortSignal.timeout(45000), ...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}: ${data.error || 'Request failed'}`), {status:response.status});
  return data;
}
try {
  const manifest = await request('/manifest.webmanifest');
  assert.equal(manifest.display,'standalone');assert.ok(manifest.icons.some(i=>i.sizes==='192x192'));assert.ok(manifest.icons.some(i=>i.sizes==='512x512'));
  const sw = await fetch(new URL('/sw.js',base),{signal:AbortSignal.timeout(30000)});
  assert.ok(sw.ok);const source=await sw.text();assert.match(source,/krikbuzz-shell-[a-f0-9]{16}/);assert.match(source,/PRECACHE = /);assert.match(source,/\/index\.html/);
  console.log('PWA assets PASS: install manifest and versioned service worker are served. Actual offline reload requires a browser test.');
  const push=await request(match+'/push');assert.equal(typeof push.enabled,'boolean');if(push.enabled)assert.ok(push.publicKey);
  console.log(`Push configuration: ${push.enabled?'enabled (delivery requires browser test)':'disabled (optional VAPID configuration)'}.`);
  let result=null;const end=Date.now()+240000;
  while(!result&&Date.now()<end){result=(await request(match+'/summary')).summary;if(!result)await sleep(3000);}
  assert.ok(result,'No completed innings yet.');
  if(result.source==='facts')result=(await request(match+'/summary',{innings:result.innings})).summary;
  const verified=await request(`${match}/balls?since=${Math.max(0,result.asOfSeq-1)}`);
  const ball=verified.balls.find(b=>b.seq===result.asOfSeq);
  assert.ok(ball?.inningsCompleted,'Summary must refer to a completed innings');assert.equal(result.score.runs,ball.score.runs);assert.equal(result.score.wickets,ball.score.wickets);
  assert.ok(['gemini','asi'].includes(result.source),'No real AI-curated summary yet.');assert.equal(result.highlights.length,3);assert.equal(new Set(result.highlights).size,3);
  console.log(`AI innings review PASS (${result.source}, seq ${result.asOfSeq}): ${result.summary}`);
  for(const line of result.highlights)console.log(`  - ${line}`);
  const latest=(await request(match+'/summary')).summary;
  if(latest?.innings===result.innings){assert.deepEqual(latest,result);console.log('Saved review PASS: GET returns the same AI result without another AI request.');}
  else console.log('Persistence check deferred: a new innings completed during verification.');
} catch(err){console.error(err.message);process.exitCode=1;}
