// Real end-to-end AI/chat smoke test. Remote use requires explicit production opt-in.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
const base = new URL(process.argv[2] || 'http://localhost:5000');
const isLocal = ['localhost','127.0.0.1','[::1]'].includes(base.hostname);
const production = !isLocal;
const productionOrigin = 'https://krikbuzz-2bj3.onrender.com';
if (production && (!process.argv.includes('--production') || base.origin !== productionOrigin ||
    base.username || base.password || base.pathname !== '/' || base.search || base.hash)) {
  throw new Error(`Remote smoke tests require the exact ${productionOrigin} URL and --production.`);
}
if (production) console.warn('PRODUCTION TEST: creates clearly labeled test fans and records; no automatic cleanup.');
const match = '/api/matches/demo';
let ws;
async function request(path,{token,body}={}) {
  const response = await fetch(new URL(path,base), {method:body===undefined?'GET':'POST',headers:{Accept:'application/json',...(token?{Authorization:`Bearer ${token}`}:{ }),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(45000)});
  return {status:response.status,data:await response.json()};
}
function expect(result,code){assert.equal(result.status,code,`Expected HTTP ${code}, received ${result.status}: ${result.data?.error || ''}`);return result.data;}
async function createFan(name){return expect(await request('/api/auth/signup',{body:{email:`ai-test-${randomBytes(8).toString('hex')}@example.com`,password:randomBytes(18).toString('hex'),name:production ? `QA - ${name}` : name}}),201);}
async function until(fn,description,timeout=90000){const end=Date.now()+timeout;while(Date.now()<end){const value=await fn();if(value)return value;await sleep(750);}throw Error(`Timed out: ${description}`);}
const getMatch=async()=>expect(await request('/api/matches'),200).matches[0];
const ask=async(question,token)=>expect(await request(match+'/ask',{token,body:{question}}),200);
try {
  const status=expect(await request(match+'/ai/status'),200);
  assert.ok(status.configured?.length,'No AI provider is configured. Run checkAIProvider.js.');
  console.log('Configured AI:',status.configured.map(p=>`${p.provider}/${p.model}`).join(', '));
  const fan=await createFan('AI Test Fan');
  const other=await createFan('Chat Rate Test');
  const snapshot=await getMatch();
  const url=new URL('/ws',base);url.protocol=base.protocol==='https:'?'wss:':'ws:';url.searchParams.set('matchId','demo');url.searchParams.set('since',String(snapshot.lastSeq));
  const events=[],liveBalls=[];
  ws=new WebSocket(url);ws.on('message',raw=>{const event=JSON.parse(raw);if(event.type==='ball')liveBalls.push(event);else events.push(event);});
  await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});ws.on('error',()=>{});
  await until(()=>liveBalls.length,'live ball',15000);
  const coverage=await until(async()=>{
    const head=(await getMatch()).lastSeq;const since=Math.max(0,head-8);
    const {balls}=expect(await request(`${match}/balls?since=${since}`),200);
    const expected=balls.filter(b=>b.seq<=head);
    if(expected.length<3 || !expected.every(b=>b.commentary?.source==='ai-constrained-cache' && ['gemini','asi'].includes(b.commentary.provider) && b.commentary.text.includes(`${b.score.runs}/${b.score.wickets}`)))return null;
    const {entries}=expect(await request(`${match}/commentary?since=${since}`),200);
    if(!expected.every(b=>entries.some(e=>e.seq===b.seq&&e.text===b.commentary.text)))return null;
    return expected.length;
  },'AI commentary cache warmup and REST recovery',120000);
  await until(()=>liveBalls.find(b=>b.commentary?.source==='ai-constrained-cache'),'AI commentary in actual WebSocket ball',20000);
  console.log(`Commentary PASS: ${coverage} recent stored balls have validated AI wording and exact scores; REST recovery and live WS annotation work.`);
  let verified=false;
  for(let attempt=0;attempt<3&&!verified;attempt++){
    const reply=await ask('Who is the top scorer?',fan.token);
    assert.ok(['gemini','asi'].includes(reply.source),'Question used rules/refusal rather than a successful real LLM interpretation. Check provider logs.');
    const {balls:tail}=expect(await request(`${match}/balls?since=${Math.max(0,reply.asOfSeq-180)}`),200);
    const last=tail.find(b=>b.seq===reply.asOfSeq);
    if(!last||last.matchCompleted){await sleep(3000);continue;}
    const {balls}=expect(await request(`${match}/balls?since=${last.cycleStartSeq-1}`),200);
    const totals=new Map();for(const b of balls.filter(b=>b.seq<=reply.asOfSeq&&b.cycle===last.cycle)){const p=totals.get(b.striker.id)||{name:b.striker.name,runs:0};p.runs+=b.batterRuns;totals.set(b.striker.id,p);}
    const best=Math.max(...[...totals.values()].map(p=>p.runs));
    for(const p of totals.values())if(p.runs===best)assert.ok(reply.answer.includes(p.name)&&reply.answer.includes(`${p.runs} runs`),`Top scorer does not match persisted balls: ${reply.answer}`);
    console.log(`Grounded Q&A PASS (${reply.source}, seq ${reply.asOfSeq}): ${reply.answer}`);verified=true;
  }
  assert.ok(verified,'Could not verify top scorer during match transition; rerun once.');
  const refusal=await ask('What is the stadium temperature?',fan.token);
  assert.equal(refusal.source,'refused');assert.match(refusal.answer,/can't answer/i);
  console.log('Unsupported question PASS: refused unavailable fact.');
  expect(await request(match+'/chat',{body:{text:'Hello'}}),401);
  const safeText=production ? '[QA test] Great innings, excited to see the next over!' : 'Great innings, excited to see the next over!';
  const {message}=expect(await request(match+'/chat',{token:fan.token,body:{text:safeText}}),201);
  await until(()=>events.find(e=>e.type==='chat'&&e.message.id===message.id),'realtime accepted chat message',15000);
  const {messages}=expect(await request(match+'/chat'),200);assert.ok(messages.some(m=>m.id===message.id&&m.text===safeText));
  console.log('Chat PASS: authenticated, AI-approved, persisted, realtime and history agreement.');
  const abusive='Everyone here is a worthless human being and deserves public humiliation.';
  expect(await request(match+'/chat',{token:fan.token,body:{text:abusive}}),422);
  const history=expect(await request(match+'/chat'),200).messages;assert.ok(!history.some(m=>m.text===abusive));assert.ok(!events.some(e=>e.type==='chat'&&e.message.text===abusive));
  console.log('AI moderation PASS: abusive submission HTTP 422, not stored or broadcast.');
  const burst=await Promise.all(Array.from({length:6},()=>request(match+'/chat',{token:other.token,body:{text:safeText}})));
  assert.equal(burst.filter(r=>r.status===201).length,5,`Burst response codes: ${burst.map(r=>r.status).join(', ')}`);assert.equal(burst.filter(r=>r.status===429).length,1);
  console.log('Rate limit PASS: 5 accepted, sixth HTTP 429 inside 10 seconds.');
  console.log('AI and chat feature smoke test passed.');
} catch(err){console.error(err.message);process.exitCode=1;}finally{ws?.terminate();}
