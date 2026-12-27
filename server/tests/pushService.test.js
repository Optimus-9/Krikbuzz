import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH,randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { validPushEndpoint, validateSubscription, vapidConfig, createPushService, createPushTransport } from '../src/services/pushService.js';
const ecdh=createECDH('prime256v1');ecdh.generateKeys();
const priv=Buffer.concat([Buffer.alloc(32-ecdh.getPrivateKey().length),ecdh.getPrivateKey()]);
const env={VAPID_PUBLIC_KEY:ecdh.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:priv.toString('base64url'),VAPID_SUBJECT:'https://example.com'};
const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/abc',keys:{p256dh:env.VAPID_PUBLIC_KEY,auth:randomBytes(16).toString('base64url')}};
test('push validates only trusted HTTPS endpoints and real browser key shapes',()=>{
  assert.equal(validPushEndpoint(subscription.endpoint),true);assert.deepEqual(validateSubscription(subscription),subscription);
  for(const url of ['http://fcm.googleapis.com/fcm/send/abc','https://fcm.googleapis.com.evil.example/fcm/send/abc','https://127.0.0.1/','https://fcm.googleapis.com:8443/fcm/send/abc','https://fcm.googleapis.com@evil.example/fcm/send/abc','https://fcm.googleapis.com/other'])assert.equal(validPushEndpoint(url),false,url);
  assert.throws(()=>validateSubscription({...subscription,keys:{p256dh:'x',auth:'x'}}),{status:400});
});
test('VAPID config requires a matching private/public pair and safe subject',()=>{
  assert.equal(vapidConfig(env).publicKey,env.VAPID_PUBLIC_KEY);assert.equal(vapidConfig({...env,VAPID_PRIVATE_KEY:randomBytes(32).toString('base64url')}),null);assert.equal(vapidConfig({...env,VAPID_SUBJECT:''}),null);
});
test('encrypted push transport forbids redirects and sets bounded request deadline',async()=>{
  let invoked=0;
  const transport=createPushTransport({generateRequestDetails:()=>({endpoint:subscription.endpoint,headers:{TTL:'60'},body:Buffer.from('ciphertext')})},async(url,opts)=>{invoked++;assert.equal(url,subscription.endpoint);assert.equal(opts.redirect,'error');assert.equal(opts.method,'POST');assert.ok(opts.signal instanceof AbortSignal);return {ok:false,status:410};});
  await assert.rejects(transport(subscription,'payload',{TTL:60,timeout:5000,vapidDetails:vapidConfig(env)}),{statusCode:410});assert.equal(invoked,1);
});
test('push sends only committed wicket events and removes expired endpoints without blocking simulator',async()=>{
  let listener, sent=0, deleted=0;const records=[];
  const service=createPushService({Subscription:{findById:()=>({lean:async()=>null}),countDocuments:async()=>0,updateOne:async(q,u)=>records.push({_id:q._id,...u.$set}),find:()=>({sort:()=>({limit:()=>({lean:async()=>records})})}),deleteOne:async()=>deleted++},simulator:{onDelivery:fn=>{listener=fn;return()=>{listener=null;};}},vapid:vapidConfig(env),sendNotification:async(_sub,payload)=>{sent++;assert.equal(JSON.parse(payload).seq,2);throw Object.assign(new Error('gone'),{statusCode:410});}});
  await service.subscribe({id:'fan'},subscription);service.start();listener({matchId:'demo',seq:1,isWicket:false});assert.equal(sent,0);
  listener({matchId:'demo',seq:2,isWicket:true,striker:{name:'Asha'},score:{runs:10,wickets:1,overs:'1.0'}});assert.equal(sent,0);
  for(let i=0;i<20&&!deleted;i++)await sleep(5);
  assert.equal(sent,1);assert.equal(deleted,1);await service.stop();assert.equal(listener,null);
});
test('disabled push never subscribes or starts listeners',async()=>{
  const service=createPushService({vapid:null,simulator:{onDelivery:()=>{throw Error('must not subscribe');}}});assert.deepEqual(service.status(),{enabled:false,publicKey:null});service.start();await assert.rejects(service.subscribe({id:'fan'},subscription),{status:503});await service.stop();
});
