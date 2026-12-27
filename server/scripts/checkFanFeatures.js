// Smoke test against a running LOCAL server and the development database.
// Creates two test fans and real predictions. Never prints passwords or tokens.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { WebSocket } from 'ws';
const base = new URL(process.argv[2] || 'http://localhost:5000');
if (!['localhost','127.0.0.1','[::1]'].includes(base.hostname)) throw new Error('Use this smoke test only against the local development server.');
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });
const match = '/api/matches/demo';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const buckets = ['0-5','6-10','11+'];
let ws;
async function request(path, { token, body } = {}) {
  const response = await fetch(new URL(path, base), { method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : {'Content-Type':'application/json'}) },
    ...(body === undefined ? {} : {body:JSON.stringify(body)}), signal:AbortSignal.timeout(15000) });
  return {status:response.status,data:await response.json()};
}
function expect(result, code) { assert.equal(result.status, code, `Expected HTTP ${code}, got ${result.status}: ${result.data?.error || ''}`); return result.data; }
async function createFan(name) {
  const credentials = {email:`test-${randomBytes(8).toString('hex')}@example.com`,password:randomBytes(18).toString('hex'),name};
  const {token,user} = expect(await request('/api/auth/signup',{body:{...credentials,role:'admin'}}),201);
  assert.equal(user.role,'fan'); assert.ok(!('passwordHash' in user));
  return {credentials,token,user};
}
async function until(fn, timeout=100000) {
  const end=Date.now()+timeout;
  while (Date.now()<end) { const value=await fn(); if (value) return value; await sleep(1000); }
  throw new Error('Timed out waiting for match/prediction state');
}
try {
  const fan = await createFan('Test Fan'); const other = await createFan('Test Rival');
  expect(await request('/api/auth/signup',{body:fan.credentials}),409);
  expect(await request('/api/auth/login',{body:{email:fan.credentials.email,password:'incorrect-password'}}),401);
  const login=expect(await request('/api/auth/login',{body:fan.credentials}),200);
  assert.equal(login.user.id,fan.user.id);
  expect(await request('/api/auth/me',{token:login.token+'invalid'}),401);
  expect(await request(match+'/simulate',{body:{}}),401);
  expect(await request(match+'/simulate',{token:fan.token,body:{}}),403);
  console.log('Auth PASS: signup/login, duplicate email, wrong password, invalid token, fan/admin separation.');
  const state=expect(await request('/api/matches'),200).matches[0];
  const url=new URL('/ws',base); url.protocol=base.protocol==='https:'?'wss:':'ws:'; url.searchParams.set('matchId','demo'); url.searchParams.set('since',String(state.lastSeq));
  const events=[];
  ws=new WebSocket(url); ws.on('message',raw=>{const event=JSON.parse(raw); if(event.type==='leaderboard') events.push(event);});
  await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});
  ws.on('error',()=>{});
  const own=()=>request(match+'/predictions',{token:fan.token}).then(r=>expect(r,200));
  const input=await until(async()=>{
    const {window:w}=await own();
    // Avoid an imminent innings finish; a future over could legitimately be void.
    if (w.over==null || w.over>9 || !w.started) return null;
    const current=expect(await request('/api/matches'),200).matches[0];
    if (current.innings!==w.innings || current.scoreboard.wickets>=8 ||
        (current.scoreboard.target!=null && current.scoreboard.target-current.scoreboard.runs<40)) return null;
    const body={innings:w.innings,over:w.over,bucket:'6-10'};
    const result=await request(match+'/predictions',{token:fan.token,body});
    if(result.status===409) return null;
    expect(result,201); return body;
  },420000);
  expect(await request(match+'/predictions',{token:fan.token,body:input}),409);
  console.log(`Prediction accepted; duplicate rejected (innings ${input.innings}, over ${input.over}).`);
  await until(async()=>{
    const {window:w}=expect(await request(match+'/predictions',{token:other.token}),200);
    if (w.innings===input.innings && (w.currentOver<input.over || (w.currentOver===input.over && !w.started))) return null;
    expect(await request(match+'/predictions',{token:other.token,body:input}),409);return true;
  });
  console.log('Late prediction rejected for a different user.');
  const result=await until(async()=>{const {predictions}=await own();return predictions.find(p=>p.innings===input.innings&&p.over===input.over&&p.status!=='pending');});
  assert.equal(result.status,'settled','Selected over ended before it could be played; rerun test.');
  const bucket=result.actualRuns<=5?'0-5':result.actualRuns<=10?'6-10':'11+';
  const distance=Math.abs(buckets.indexOf(bucket)-buckets.indexOf(input.bucket));
  assert.equal(result.actualBucket,bucket); assert.equal(result.points,distance===0?10:distance===1?3:0);
  const rankings=expect(await request(match+'/leaderboard'),200).leaderboard;
  assert.equal(rankings.find(row=>row.userId===fan.user.id)?.points,result.points);
  await until(()=>events.some(e=>e.leaderboard.some(r=>r.userId===fan.user.id&&r.points===result.points)),15000);
  console.log(`Settlement PASS: ${result.actualRuns} runs, ${result.actualBucket}, +${result.points} points; REST and WebSocket leaderboard agree.`);
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const admin=expect(await request('/api/auth/login',{body:{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD}}),200);
    assert.equal(admin.user.role,'admin');
    await until(async()=>{const r=await request(match+'/simulate',{token:admin.token,body:{}});if(r.status===409)return null;expect(r,200);return true;},15000);
    console.log('Admin simulation PASS.');
  } else console.log('Admin success path skipped: no ADMIN_EMAIL/ADMIN_PASSWORD configured.');
  console.log('Fan feature smoke test passed.');
} catch (err) { console.error(err.message); process.exitCode=1; }
finally { ws?.terminate(); }
