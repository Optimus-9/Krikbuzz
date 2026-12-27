import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPredictionService } from '../src/services/predictionService.js';

// Mock MongoDB operations: verifies service orchestration, not real unique indexes.
function fixture() {
  let head = { cycle: 1, cycleStartSeq: 1, innings: 1, currentOver: 1, overAttemptCount: 1, oversPerInnings: 10, lastSeq: 1 };
  const stored = [], balls = [], events = [];
  const simulator = { getState: () => head, getStartingOver: () => null, isReady: () => true,
    onDelivery: () => () => {}, onResync: () => () => {} };
  const Prediction = {
    async create(p) {
      if (stored.some(r => r.userId === p.userId && r.innings === p.innings && r.over === p.over)) throw Object.assign(new Error('duplicate'),{code:11000});
      const row = { ...p, status:'pending', points:0, actualRuns:null, actualBucket:null }; stored.push(row); return row;
    },
    async aggregate(stages) {
      if (stages[0].$match.status === 'pending') return stored.filter(p=>p.status==='pending').map(p=>({_id:{cycle:p.cycle,cycleStartSeq:p.cycleStartSeq,innings:p.innings,over:p.over}}));
      return stored.filter(p=>p.status==='settled').map(p=>({userId:p.userId,name:p.name,points:p.points,correct:Number(p.points===10),predictions:1}));
    },
    async updateMany(filter, update) {
      let modifiedCount = 0;
      for (const p of stored) if (Object.entries(filter).every(([k,v])=>p[k]===v)) { Object.assign(p, update.$set); modifiedCount++; }
      return {modifiedCount};
    },
  };
  const service = createPredictionService({ Prediction, simulator, repository:{findRange:async (id, after, through)=>balls.filter(b=>b.seq>after&&b.seq<=through)},broadcast:(id,event)=>events.push(event),logger:{error:()=>{}} });
  return { service, stored, balls, events, advance:next=>{head={...head,...next};} };
}

test('one prediction per user and over, late or stale predictions rejected', async () => {
  const f=fixture(); const user={id:'fan1',name:'Fan'};
  try {
    const result=await f.service.submit(user,{innings:1,over:2,bucket:'6-10'});
    assert.equal(result.prediction.status,'pending');
    await assert.rejects(f.service.submit(user,{innings:1,over:2,bucket:'0-5'}),{status:409});
    f.advance({currentOver:2,overAttemptCount:1});
    await assert.rejects(f.service.submit({id:'fan2',name:'Other'},{innings:1,over:2,bucket:'6-10'}),{status:409});
    await assert.rejects(f.service.submit(user,{innings:0,over:3,bucket:'6-10'}),{status:409});
  } finally { await f.service.stop(); }
});

test('restart reconciliation scores a partial over once and broadcasts rankings', async () => {
  const f=fixture();
  try {
    // Pending prediction already exists when the worker starts/restarts.
    f.stored.push({matchId:'demo',cycle:1,cycleStartSeq:1,innings:1,over:2,userId:'fan1',name:'Fan',bucket:'6-10',status:'pending',points:0});
    f.balls.push({seq:1,cycle:1,innings:1,over:1,runs:1},{seq:2,cycle:1,innings:1,over:2,runs:4},{seq:3,cycle:1,innings:1,over:2,runs:2,inningsCompleted:true});
    f.advance({innings:2,lastSeq:3,currentOver:1,overAttemptCount:0});
    f.service.start();
    // Settlement is asynchronous, not on the ball broadcast path.
    for (let n=0;n<100 && !f.events.length;n++) await new Promise(r=>setTimeout(r,2));
    assert.equal(f.stored[0].status,'settled'); assert.equal(f.stored[0].points,10);
    assert.equal(f.events[0].type,'leaderboard');
    assert.equal((await f.service.leaderboard())[0].points,10);
  } finally { await f.service.stop(); }
});
