#!/usr/bin/env node
// Registers the fake model endpoint as a local connector through the real admin API, so a whole Deep research job
// runs free and gives the same result every time.
//   node register-fake-model.mjs                create or refresh the connector and sync its models (models stay UNEXPOSED)
//   node register-fake-model.mjs --expose       also expose fake-good, fake-weak, fake-slow, fake-fail, fake-flaky
//   node register-fake-model.mjs --unexpose     hide them again (do this when the lane is finished)
//   node register-fake-model.mjs --remove       delete the connector
// There is no --route: the shared local routing is never changed (owner decision). Pick the fake model explicitly in
// the tests; test AUTO with the chat-service's own test double or an isolated database.
// Exposure is the gate to the chat picker and to automatic routing: while the models are UNEXPOSED nobody else on this
// stack can get one by accident. Expose only for the minutes a test needs them.
import { adminToken, call } from './lib/api.mjs';
import { env } from './lib/util.mjs';

const NAME = 'DR E2E fake model (local only)';
const BASE_URL = env('DR_E2E_MODEL_URL', 'http://dr-e2e-model:9300/v1');
const MODEL_KEYS = [
  'gpt-fake-good',
  'gpt-fake-weak',
  'gpt-fake-slow',
  'gpt-fake-fail',
  'gpt-fake-flaky',
];

const token = await adminToken();
const list = await call('GET', '/connectors?limit=100', { token });
const found = (list.json?.data ?? []).find((connector) => connector.name === NAME);

if (process.argv.includes('--remove')) {
  if (found === undefined) console.log('no such connector');
  else
    console.log(
      `delete: HTTP ${(await call('DELETE', `/connectors/${found.id}`, { token })).status}`,
    );
  process.exit(0);
}

let connector = found;
if (connector === undefined) {
  const created = await call('POST', '/connectors', {
    token,
    body: {
      name: NAME,
      provider: 'OPENAI',
      authType: 'API_KEY',
      apiKey: 'fake-key-ok',
      baseUrl: BASE_URL,
      isPayAsYouGo: false,
    },
  });
  if (created.status !== 201)
    throw new Error(
      `cannot create the connector: HTTP ${created.status} ${created.text.slice(0, 300)}`,
    );
  connector = created.json;
  console.log(`created connector ${connector.id}`);
} else {
  console.log(`connector exists ${connector.id}`);
}
const test = await call('POST', `/connectors/${connector.id}/test`, { token });
console.log(`test: HTTP ${test.status} ${JSON.stringify(test.json)?.slice(0, 160)}`);
const sync = await call('POST', `/connectors/${connector.id}/sync`, { token });
console.log(`sync: HTTP ${sync.status} ${JSON.stringify(sync.json)?.slice(0, 200)}`);
const models = await call('GET', `/connectors/${connector.id}/models`, { token });
console.log(
  `models: ${(models.json ?? []).map((m) => `${m.modelKey}[${m.exposure}] ctx=${m.maxContextTokens} out=${m.maxOutputTokens}`).join(', ')}`,
);

for (const [flag, exposed] of [
  ['--expose', true],
  ['--unexpose', false],
]) {
  if (process.argv.includes(flag)) {
    const res = await call('PUT', `/connectors/${connector.id}/models/exposure`, {
      token,
      body: { modelKeys: MODEL_KEYS, exposed },
    });
    console.log(`${flag}: HTTP ${res.status} ${JSON.stringify(res.json)?.slice(0, 200)}`);
  }
}

if (process.argv.includes('--route')) {
  console.log('--route is not supported: the shared local routing is never changed by this lane.');
  process.exitCode = 2;
}
