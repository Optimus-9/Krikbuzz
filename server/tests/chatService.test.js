import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatService, normalizeChatText } from '../src/services/chatService.js';
import { createRateLimit } from '../src/services/rateLimit.js';
const user={id:'507f1f77bcf86cd799439011',name:'Fan'};
function fixture(generate=async()=>({value:{allow:true}})){
  let time=1000;const rows=[],events=[];
  const ChatMessage={create:async doc=>{const row={_id:String(rows.length+1),...doc};rows.push(row);return row;},find:()=>({sort:()=>({limit:()=>({lean:async()=>[...rows].reverse()})})})};
  const chat=createChatService({ChatMessage,ai:{generate},broadcast:(_,event)=>{assert.ok(rows.find(r=>r._id===event.message.id));events.push(event);},now:()=>time});
  return {chat,rows,events,advance:n=>{time+=n;}};
}
test('chat validates messages, persists approved text before realtime broadcast, and restores history', async()=>{
  const f=fixture();
  assert.throws(()=>normalizeChatText('   '),err=>err.status===400);
  const result=await f.chat.submit(user,{text:'  Great   shot!  '});
  assert.equal(result.message.text,'Great shot!');assert.equal(f.rows.length,1);assert.equal(f.events[0].type,'chat');assert.equal((await f.chat.recent())[0].text,'Great shot!');
});
test('AI rejects subtle abuse with 422 and never persists or broadcasts it',async()=>{
  let calls=0;const f=fixture(async()=>{calls++;return {value:{allow:false}};});
  await assert.rejects(f.chat.submit(user,{text:'Everyone here deserves public humiliation.'}),err=>err.status===422);
  assert.equal(calls,1);assert.equal(f.rows.length,0);assert.equal(f.events.length,0);
  await assert.rejects(f.chat.submit(user,{text:'You are an idiot.'}),err=>err.status===422);
  assert.equal(f.rows.length,0);
});
test('moderation fails closed on provider outage or malformed decision',async()=>{
  for(const generate of [async()=>{throw Error('offline');},async()=>({value:{allow:'true'}})]){
    const f=fixture(generate);await assert.rejects(f.chat.submit(user,{text:'Great innings!'}),err=>err.status===503);assert.equal(f.rows.length,0);assert.equal(f.events.length,0);
  }
});
test('five attempts per ten seconds even under concurrent submissions; duplicate moderation shares one call',async()=>{
  let calls=0;const f=fixture(async()=>{calls++;return {value:{allow:true}};});
  const results=await Promise.allSettled(Array.from({length:6},()=>f.chat.submit(user,{text:'Come on Emerald!'})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,5);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.status===429).length,1);
  assert.equal(calls,1);assert.equal(f.rows.length,5);
  f.advance(10000);await f.chat.submit(user,{text:'Come on Emerald!'});assert.equal(f.rows.length,6);
});
test('rate limiter isolates identities and bounds stale keys',()=>{
  let time=0;const take=createRateLimit({limit:1,windowMs:100,now:()=>time,maxKeys:2});
  assert.ok(take('a'));assert.ok(!take('a'));assert.ok(take('b'));assert.ok(!take('c'));time=101;assert.ok(take('c'));
});
