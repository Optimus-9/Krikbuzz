import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSummaryService, inningsFacts, validateSelection } from '../src/services/summaryService.js';
const teams = [{name:'Emerald XI'},{name:'Lime Strikers'}];
const ball = (seq, runs, fields={}) => ({ matchId:'demo', seq, cycle:1, cycleStartSeq:1, innings:1, inningsNumber:1, over:1, attemptInOver:seq,
  outcome:String(runs), runs, batterRuns:runs, extraRuns:0, isLegal:true, isWicket:false, striker:{id:'a',name:'Asha'}, score:{runs:0,wickets:0,overs:'0.0',runRate:0,target:null}, ...fields });
const rows = [ball(1,4),ball(2,1,{outcome:'WD',batterRuns:0,extraRuns:1,isLegal:false}),ball(3,6,{inningsCompleted:true,score:{runs:11,wickets:0,overs:'0.2',runRate:33,target:null}})];
const boundary = rows.at(-1);
function mock({ bad = false, saved = new Map(), time = () => 100000 } = {}) {
  let calls = 0, broadcasts = 0;
  const service = createSummaryService({
    Summary:{ findById:id=>({lean:async()=>saved.get(id)}), countDocuments:async()=>saved.size, updateOne:async(q,u)=>saved.set(q._id,u.$set) },
    ai:{generate:async(_prompt,input)=>{calls++; await new Promise(r=>setTimeout(r,5)); return {value:{lead:input.leads[0],highlightIds:bad?['batting','batting','x']:['target','batting','extras']},provider:'gemini',model:'test'};}},
    simulator:{isReady:()=>true,getState:()=>({innings:2,lastSeq:3,teams})},
    repository:{findLatestCompleted:async()=>boundary,findByCycle:async()=>rows}, publicBall:b=>b, broadcast:()=>broadcasts++, now:time,
  });
  return {service,saved,get calls(){return calls;},get broadcasts(){return broadcasts;}};
}
test('summary computes real batting, extras, boundary and target facts',()=>{
  const facts=inningsFacts(rows,boundary,teams);
  assert.equal(facts.team,'Emerald XI');assert.equal(facts.asOfSeq,3);
  assert.match(facts.candidates.find(x=>x.id==='batting').text,/Asha \(10 from 2 balls\)/);
  assert.match(facts.candidates.find(x=>x.id==='boundaries').text,/1 four and 1 six/);
  assert.match(facts.candidates.find(x=>x.id==='extras').text,/1 run/);
  assert.match(facts.candidates.find(x=>x.id==='target').text,/12 runs/);
});
test('summary rejects missing rows, invalid model highlights and invented lead',()=>{
  assert.throws(()=>inningsFacts([rows[0],rows[2]],boundary,teams),/incomplete/);
  const f=inningsFacts(rows,boundary,teams);
  assert.equal(validateSelection({lead:f.leads[0],highlightIds:['batting','batting','extras']},f),null);
  assert.equal(validateSelection({lead:'Invented 200 runs',highlightIds:['batting','extras','target']},f),null);
});
test('summary GET is free, concurrent generation is deduplicated and cache survives restart',async()=>{
  const m=mock();const first=await m.service.latest();assert.equal(first.summary.source,'facts');assert.equal(m.calls,0);
  const replies=await Promise.all(Array.from({length:5},()=>m.service.generate({innings:1})));
  assert.equal(m.calls,1);assert.equal(m.broadcasts,1);assert.equal(replies[0].summary.highlights.length,3);assert.equal(replies[0].summary.source,'gemini');
  const restored=mock({saved:m.saved});assert.equal((await restored.service.latest()).summary.source,'gemini');
  await restored.service.generate({innings:1});assert.equal(restored.calls,0);
});
test('summary refuses stale innings, invalid AI output and immediate retry',async()=>{
  const m=mock({bad:true});await assert.rejects(m.service.generate({innings:99}),{status:409});
  await assert.rejects(m.service.generate({innings:1}),{status:503});assert.equal((await m.service.latest()).summary.source,'facts');
  await assert.rejects(m.service.generate({innings:1}),{status:429});assert.equal(m.saved.size,0);
});
test('second innings summary checks first innings boundary and tie facts',()=>{
  const second=ball(4,10,{innings:2,inningsNumber:2,attemptInOver:1,inningsCompleted:true,matchCompleted:true,score:{runs:11,wickets:1,overs:'0.1',runRate:66,target:12}});
  const f=inningsFacts([...rows,second],second,teams);assert.equal(f.team,'Lime Strikers');assert.match(f.candidates.find(x=>x.id==='chase').text,/tied/);
  assert.throws(()=>inningsFacts([second],second,teams),/start is missing/);
});
