import test from 'node:test';
import assert from 'node:assert/strict';
import { AIUnavailable, AIContentBlocked, createAIProvider, parseAIJSON } from '../src/services/aiProvider.js';
const logger = { warn() {} };
const geminiResponse = value => ({ ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] }) });

test('AI JSON parser accepts structured output only, not arbitrary prose', () => {
  assert.deepEqual(parseAIJSON('```json\n{"allow":true}\n```'), { allow: true });
  assert.throws(() => parseAIJSON('Hello, allow this message'));
  assert.throws(() => parseAIJSON('[1,2]'));
});
test('Gemini sends credentials only in header; ASI requires explicit opt-in', async () => {
  const requests = [];
  const ai = createAIProvider({ env: { GEMINI_API_KEY: 'fake-gemini', ASI_API_KEY: 'fake-asi' }, logger,
    fetchImpl: async (url, options) => { requests.push({url,options}); return geminiResponse({ allow:true }); } });
  const response = await ai.generate('moderate', { text:'Good shot!' });
  assert.equal(response.provider, 'gemini');
  assert.equal(requests[0].options.headers['x-goog-api-key'], 'fake-gemini');
  assert.ok(!requests[0].url.includes('fake-gemini'));
  assert.equal(ai.configured.length, 1);
  assert.equal(JSON.stringify(ai.configured).includes('fake-'), false);
});
test('explicit ASI fallback works on rate limit but never bypasses safety refusal', async () => {
  const env = { GEMINI_API_KEY:'fake', ASI_API_KEY:'fake', AI_ALLOW_ASI:'true' };
  const ai = createAIProvider({ env, logger, fetchImpl: async url => url.includes('googleapis') ? { ok:false,status:429 } : { ok:true,json:async()=>({choices:[{message:{content:'{"allow":true}'}}]}) } });
  assert.equal((await ai.generate('system', {})).provider, 'asi');
  let calls = 0;
  const safety = createAIProvider({ env, logger, fetchImpl:async()=>{calls++;return {ok:true,json:async()=>({promptFeedback:{blockReason:'SAFETY'}})};} });
  await assert.rejects(safety.generate('system', {}), AIContentBlocked);
  assert.equal(calls,1);
});
test('AI request budget fails explicitly rather than sending unlimited requests', async () => {
  let calls=0, time=1000;
  const ai = createAIProvider({ env:{GEMINI_API_KEY:'fake',AI_REQUESTS_PER_MINUTE:'1'}, now:()=>time, logger,
    fetchImpl: async()=>{calls++;return geminiResponse({allow:true});} });
  await ai.generate('system',{});
  await assert.rejects(ai.generate('system',{}),AIUnavailable);
  assert.equal(calls,1);
  time+=60001;
  await ai.generate('system',{}); assert.equal(calls,2);
});
