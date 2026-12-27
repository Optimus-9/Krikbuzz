// One real, low-cost request. Never prints a key or the provider response body.
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createAIProvider } from '../src/services/aiProvider.js';
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });
const ai = createAIProvider();
console.log('Configured providers:', ai.configured.map(p => `${p.provider}/${p.model}`).join(', ') || 'none');
try {
  const result = await ai.generate('Return only a JSON object with ok set to true.', { check: 'Krikbuzz connectivity' }, { maxTokens: 256 });
  if (result.value.ok !== true) throw new Error('Provider did not return the expected JSON.');
  console.log(`AI provider PASS: ${result.provider}/${result.model} returned valid structured JSON.`);
} catch {
  console.error('AI provider FAIL: verify model, key and available free quota in provider dashboard. Do not paste keys into chat.');
  process.exitCode = 1;
}
