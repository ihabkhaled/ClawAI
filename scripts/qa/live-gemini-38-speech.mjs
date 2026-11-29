#!/usr/bin/env node
// Live proof (2026-11-29): "Read aloud" and speech generation run on Gemini 3.8 TTS and store one
// valid WAV. Local dev stack only; uses the admin from .env. Deletes the chat it creates.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-gemini-38-speech.mjs
import { execFileSync } from 'node:child_process';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const CHAT_CONTAINER = process.env.LIVE_QA_CHAT_CONTAINER ?? 'claw-chat-service-1';
const MODEL = 'gemini-3.8-flash-lite-tts';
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
const download = async (fileId, token) => {
  const res = await fetch(`${BASE}/files/download/${fileId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return Buffer.from(await res.arrayBuffer());
};
/** One RIFF header only: a finished WAV that was wrapped again would carry a second one at 44. */
const wavFacts = (bytes) => ({
  riff: bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE',
  doubled: bytes.toString('ascii', 44, 48) === 'RIFF',
  size: bytes.length,
});
const isOneWav = (bytes) => {
  const facts = wavFacts(bytes);
  return facts.riff && !facts.doubled && facts.size > 10_000;
};
const poll = async (read, done, tries = 60) => {
  let last = null;
  for (let i = 0; i < tries; i += 1) {
    last = await read();
    if (done(last)) return last;
    await wait(2000);
  }
  return last;
};

const login = await call('POST', '/auth/login', null, {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
const userId = login.data?.user?.id;
if (!token) throw new Error(`login failed ${login.status}`);

const chat = await call('POST', '/chat-threads', token, {
  title: 'QA speech 3.8',
  useMemory: false,
});
try {
  await call('POST', '/chat-messages', token, {
    threadId: chat.data?.id,
    content: 'Reply with exactly this sentence: The river bridge opens again on Monday morning.',
    routingMode: 'MANUAL_MODEL',
    provider: 'OLLAMA',
    model: 'deepseek-v4.1-flash',
  });
  const reply = await poll(
    async () => (await call('GET', `/chat-messages/thread/${chat.data?.id}?limit=20`, token)).data,
    (page) => (page?.data ?? []).some((m) => m.role === 'ASSISTANT' && m.content),
  );
  const message = (reply?.data ?? []).find((m) => m.role === 'ASSISTANT');
  check('assistant replied', Boolean(message?.content));

  const started = await call('POST', `/chat-messages/${message?.id}/speech`, token);
  const speech = await poll(
    async () => (await call('GET', `/chat-messages/${message?.id}/speech`, token)).data,
    (state) => ['READY', 'PARTIAL', 'FAILED'].includes(state?.status),
  );
  check(
    'read aloud finished',
    speech?.status === 'READY',
    `start HTTP ${started.status}, status ${speech?.status} ${speech?.errorCode ?? ''}`,
  );
  const segment = speech?.segments?.[0];
  const spoken = segment ? await download(segment.fileId, token) : Buffer.alloc(0);
  check('read-aloud audio is one valid WAV', isOneWav(spoken), JSON.stringify(wavFacts(spoken)));
  const log = execFileSync('docker', ['logs', '--since', '3m', CHAT_CONTAINER], {
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 32 * 1024 * 1024,
  }).toString();
  const attempts = log.split('\n').filter((line) => line.includes('ttsAttempt'));
  check(
    `read aloud used ${MODEL}`,
    attempts.some((line) => line.includes(MODEL)),
    attempts.at(-1)?.slice(-200) ?? 'no ttsAttempt line',
  );

  // Speech generation (image-service) with no model named: the new default.
  const generateScript = `
    const r = await fetch(process.env.IMAGE_SERVICE_URL + '/api/v1/internal/audio/generate', {
      method: 'POST',
      headers: { Authorization: 'Service ' + process.env.INTER_SERVICE_AUTH_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: ${JSON.stringify(userId)}, kind: 'SPEECH', provider: 'AUDIO_GEMINI',
        prompt: 'Welcome. This short clip was made with the new speech model.', voice: 'Kore' }),
    });
    console.log(JSON.stringify({ status: r.status, data: await r.json() }));
  `;
  const out = JSON.parse(
    execFileSync('docker', ['exec', '-i', CHAT_CONTAINER, 'node', '--input-type=module'], {
      input: generateScript,
    })
      .toString()
      .trim()
      .split('\n')
      .at(-1),
  );
  const generationId = out.data?.generationId ?? out.data?.id;
  check(
    'speech generation accepted',
    out.status < 300 && Boolean(generationId),
    `HTTP ${out.status}`,
  );
  const done = await poll(
    async () => (await call('GET', `/audio/${generationId}`, token)).data,
    (row) => ['COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELLED'].includes(row?.status),
  );
  check(
    'speech generation completed on the 3.8 default',
    done?.status === 'COMPLETED' && String(done?.model).includes(MODEL),
    `${done?.status} ${done?.model} ${done?.errorCode ?? ''} ${done?.durationSec ?? ''}s`,
  );
  const fileId = done?.assetUrl?.split('/').filter(Boolean).at(-1);
  const clip = fileId ? await download(fileId, token) : Buffer.alloc(0);
  check('generated audio is one valid WAV', isOneWav(clip), JSON.stringify(wavFacts(clip)));
} finally {
  const removed = await call('DELETE', `/chat-threads/${chat.data?.id}`, token);
  console.log(`cleanup: chat delete HTTP ${removed.status}`);
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
