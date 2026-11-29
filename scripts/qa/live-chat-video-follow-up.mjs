#!/usr/bin/env node
// Live proof (2026-11-29, rules/42 item 26): a follow-up still knows what a video showed on a model
// that cannot see. The clip is silent and the first answer is only "OK", so the second answer can
// only come from the frame descriptions saved on the first answer. Local dev stack only.
//   LIVE_QA_CLIPS=<dir with court.mp4> NODE_EXTRA_CA_CERTS=certs/rootCA.pem \
//     node --env-file=.env scripts/qa/live-chat-video-follow-up.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const DIR = process.env.LIVE_QA_CLIPS;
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

const bytes = readFileSync(join(DIR, 'court.mp4'));
const up = await call('POST', '/files/upload', token, {
  filename: 'court.mp4',
  mimeType: 'video/mp4',
  sizeBytes: bytes.length,
  content: bytes.toString('base64'),
});
const fileId = up.data?.id;
if (!fileId) throw new Error(`upload failed ${up.status}`);
for (let i = 0; i < 60; i += 1) {
  const file = await call('GET', `/files/${fileId}`, token);
  if (['COMPLETED', 'FAILED'].includes(file.data?.ingestionStatus)) break;
  await wait(3000);
}
const thread = await call('POST', '/chat-threads', token, {
  title: 'QA video follow-up',
  useMemory: false,
});
const assistantRows = async () => {
  const list = await call('GET', `/chat-messages/thread/${thread.data.id}?limit=20`, token);
  return (list.data?.data ?? []).filter((row) => row.role === 'ASSISTANT' && row.content);
};
const ask = async (content, extra = {}) => {
  // The list's order is not assumed: the reply is the row that was not there before.
  const before = new Set((await assistantRows()).map((row) => row.id));
  const sent = await call('POST', '/chat-messages', token, {
    threadId: thread.data.id,
    content,
    routingMode: 'MANUAL_MODEL',
    provider: 'OLLAMA',
    model: 'deepseek-v4.1-flash',
    ...extra,
  });
  if (sent.status >= 300) throw new Error(`send failed ${sent.status} ${sent.data?.code}`);
  for (let i = 0; i < 80; i += 1) {
    await wait(3000);
    const fresh = (await assistantRows()).find((row) => !before.has(row.id));
    if (fresh) return fresh;
  }
  return undefined;
};
try {
  const first = await ask('Reply with only the word OK. I will ask about this clip next.', {
    fileIds: [fileId],
  });
  check('first answer arrived', Boolean(first), String(first?.content).slice(0, 60));
  const saved = first?.metadata?.videoObservations?.find((video) => video.fileId === fileId);
  check(
    'frame descriptions saved on the answer',
    (saved?.frames?.length ?? 0) >= 1,
    `${saved?.frames?.length ?? 0} frames`,
  );
  check(
    'first answer carries no scene details',
    !/judge|court|warning/iu.test(String(first?.content)),
  );
  const second = await ask(
    'Now, from that video only: what did the picture show? Quote any words that were on screen.',
  );
  check(
    'the follow-up knows what the frames showed',
    /judge|court|warning/iu.test(String(second?.content)),
    String(second?.content).replaceAll('\n', ' ').slice(0, 300),
  );
} finally {
  await call('DELETE', `/chat-threads/${thread.data.id}`, token);
  await call('DELETE', `/files/${fileId}`, token);
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
