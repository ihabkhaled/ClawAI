#!/usr/bin/env node
// Live money proof (2026-11-29): one hour of audio on gemini-2.5-flash-lite is held and charged at
// Google's audio input rate. Local dev stack only: drives auth's credit reserve/finalize from inside
// the chat container (service token, never printed) for a funded local test user.
//   node scripts/qa/live-audio-input-rate.mjs <userId>
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const userId = process.argv[2];
if (!userId) throw new Error('pass a local test user id with credit');
const CHAT_CONTAINER = process.env.LIVE_QA_CHAT_CONTAINER ?? 'claw-chat-service-1';
const TEXT_TOKENS = 128;
const AUDIO_TOKENS = 115_200;
const OUTPUT_TOKENS = 12_000;
// 128 @ $0.10 + 115,200 @ $0.30 + 12,000 @ $0.40 per million, each rounded up.
const EXPECTED_MICRO_USD = 13 + 34_560 + 4_800;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const auth = (path, body) => {
  const script = `
    const r = await fetch(process.env.AUTH_SERVICE_URL + '/api/v1/internal/credit/${path}', {
      method: 'POST',
      headers: { Authorization: 'Service ' + process.env.INTER_SERVICE_AUTH_TOKEN, 'Content-Type': 'application/json' },
      body: ${JSON.stringify(JSON.stringify(body))},
    });
    console.log(JSON.stringify({ status: r.status, data: await r.json().catch(() => null) }));
  `;
  const out = execFileSync(
    'docker',
    ['exec', '-i', CHAT_CONTAINER, 'node', '--input-type=module'],
    {
      input: script,
    },
  ).toString();
  return JSON.parse(out.trim().split('\n').at(-1));
};

const requestId = `qa-audio-rate:${randomUUID()}`;
const held = auth('reserve', {
  userId,
  requestId,
  provider: 'GEMINI',
  model: 'gemini-2.5-flash-lite',
  surface: 'TRANSCRIPTION',
  promptTokens: TEXT_TOKENS + AUDIO_TOKENS,
  cachedPromptTokens: 0,
  audioPromptTokens: AUDIO_TOKENS,
  requestedMaxOutputTokens: OUTPUT_TOKENS,
});
check(
  'hold taken',
  held.status === 200 || held.status === 201,
  `HTTP ${held.status} ${JSON.stringify(held.data).slice(0, 200)}`,
);
check(
  'hold covers the audio premium',
  held.data?.heldMicroUsd >= EXPECTED_MICRO_USD,
  `held ${held.data?.heldMicroUsd}`,
);
const settled = auth('finalize', {
  reservationId: held.data?.reservationId,
  usage: {
    promptTokens: TEXT_TOKENS + AUDIO_TOKENS,
    completionTokens: OUTPUT_TOKENS,
    cachedPromptTokens: 0,
    audioPromptTokens: AUDIO_TOKENS,
    reasoningTokens: 0,
  },
});
console.log(`   finalize HTTP ${settled.status} ${JSON.stringify(settled.data)}`);
const row = execFileSync(
  'docker',
  ['exec', '-i', 'claw-pg-auth', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],
  {
    input: `select actual_cost_micro_usd, raw_input_tokens, state from weighted_usage_records where request_id = '${requestId}';`,
  },
)
  .toString()
  .trim();
const [cost, rawInput, state] = row.split('|');
check(
  'charged at the audio rate (text rate would be 16,333)',
  Number(cost) === EXPECTED_MICRO_USD,
  `cost ${cost} µUSD, state ${state}`,
);
check(
  'report keeps every input token',
  Number(rawInput) === TEXT_TOKENS + AUDIO_TOKENS,
  `raw input ${rawInput}`,
);
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
