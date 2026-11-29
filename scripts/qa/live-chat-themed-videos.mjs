#!/usr/bin/env node
// Live proof (2026-11-29): several attached videos on a model that cannot see all reach it, and it
// connects them by theme. Local dev stack only; uses the admin from .env; makes three short silent
// clips (only their frames carry meaning). Costs a few cents of helper vision and one reply.
//   LIVE_QA_CLIPS=<dir with court.mp4 minister.mp4 cityhall.mp4> \
//     NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-chat-themed-videos.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const DIR = process.env.LIVE_QA_CLIPS;
const PROVIDER = process.env.LIVE_QA_PROVIDER ?? 'OLLAMA';
const MODEL = process.env.LIVE_QA_MODEL ?? 'deepseek-v4.1-flash';
// LIVE_QA_SHORT=1: the user asks for two sentences, which must be respected.
const SHORT = process.env.LIVE_QA_SHORT === '1';
if (!DIR) throw new Error('Set LIVE_QA_CLIPS');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const call = async (method, path, token, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const login = await call('POST', '/auth/login', null, {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
if (!token) throw new Error(`login failed ${login.status}`);

const ids = [];
for (const name of ['court', 'minister', 'cityhall']) {
  const bytes = readFileSync(join(DIR, `${name}.mp4`));
  const up = await call('POST', '/files/upload', token, {
    filename: `${name}.mp4`,
    mimeType: 'video/mp4',
    sizeBytes: bytes.length,
    content: bytes.toString('base64'),
  });
  if (!up.data?.id) throw new Error(`upload ${name} failed ${up.status}`);
  ids.push(up.data.id);
}
for (const id of ids) {
  for (let i = 0; i < 60; i += 1) {
    const file = await call('GET', `/files/${id}`, token);
    if (['COMPLETED', 'FAILED'].includes(file.data?.ingestionStatus)) break;
    await wait(3000);
  }
}
const thread = await call('POST', '/chat-threads', token, {
  title: 'QA themed videos',
  useMemory: false,
});
const sent = await call('POST', '/chat-messages', token, {
  threadId: thread.data?.id,
  content: `A road bridge collapsed in my city last week and I am writing about it. I attached some film scenes.${SHORT ? ' Answer in two short sentences only.' : ''}`,
  fileIds: ids,
  routingMode: 'MANUAL_MODEL',
  provider: PROVIDER,
  model: MODEL,
});
check('message sent', sent.status < 300, `HTTP ${sent.status} ${sent.data?.code ?? ''}`);

let answer;
for (let i = 0; i < 80 && !answer; i += 1) {
  await wait(3000);
  const list = await call('GET', `/chat-messages/thread/${thread.data.id}?limit=20`, token);
  const rows = list.data?.data ?? list.data?.items ?? list.data ?? [];
  answer = rows.find?.((row) => row.role === 'ASSISTANT' && row.content);
}
check('an answer arrived', Boolean(answer));
const text = String(answer?.content ?? '');
writeFileSync('.ai/local/live-chat-themed-videos.txt', text);
const meta = answer?.metadata ?? {};
const videos = (meta.fileDelivery ?? []).filter((entry) => entry.mimeType === 'video/mp4');
check(
  'every video had described frames',
  videos.length === 3 && videos.every((entry) => entry.frameDelivery === 'HELPER_OBSERVATIONS'),
  videos
    .map(
      (entry) => `${entry.filename}:${entry.frameDelivery}:${entry.frameTimestampsMs?.length ?? 0}`,
    )
    .join(' '),
);
if (SHORT) check('a short request gets a short answer', text.length < 800, `${text.length} chars`);
else
  check(
    'it uses what each clip shows',
    [/judge|court|warning/iu, /minister|sign|inspect|check/iu, /money|fund|repair|budget/iu].every(
      (p) => p.test(text),
    ),
  );
// A dismissal ("they are not directly related", "no connection to"), not any use of the word.
const dismissal =
  /\b(?:is|are|seems?|appears?)\s+(?:not\s+(?:directly\s+)?(?:related|relevant)|unrelated)\b|\bno\s+(?:direct\s+)?(?:relation|connection)\s+to\b/iu;
check('it does not dismiss them as unrelated', !dismissal.test(text));
console.log(`--- reply (${text.length} chars)\n${text.slice(0, 1200)}\n---`);
await call('DELETE', `/chat-threads/${thread.data.id}`, token);
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
