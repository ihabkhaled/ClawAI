#!/usr/bin/env node
// Live proof for Gemini tool turns (2026-11-29): a picked Gemini model calls the audio tool, the
// result is replayed to Gemini (with its thought signature on 3.x), and the made clip is then read
// back by the transcription path. Local dev stack only; uses the admin from .env. Costs a few
// seconds of speech and transcription.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-gemini-tool-turn.mjs [model]
const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const MODEL = process.argv[2] ?? 'gemini-3.5-flash-lite';
const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};
const call = async (token, method, path, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};

const login = await call(null, 'POST', '/auth/login', {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
if (!token) throw new Error(`login failed ${login.status}`);

const thread = await call(token, 'POST', '/chat-threads', {
  title: `qa gemini tool turn ${MODEL}`,
  routingMode: 'MANUAL_MODEL',
  preferredProvider: 'GEMINI',
  preferredModel: MODEL,
});
const threadId = thread.data?.id;
const sent = await call(token, 'POST', '/chat-messages', {
  threadId,
  content: 'Please generate a very short audio clip that says exactly: hello world.',
  routingMode: 'MANUAL_MODEL',
  provider: 'GEMINI',
  model: MODEL,
});
check('turn accepted', sent.status === 201, `HTTP ${sent.status}`);

let answer;
for (let attempt = 0; attempt < 60 && !answer; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const page = await call(token, 'GET', `/chat-messages/thread/${threadId}?limit=5`);
  const top = (page.data?.data ?? [])[0];
  if (top?.role === 'ASSISTANT' && !['STREAMING', 'PENDING'].includes(top.status)) answer = top;
}
const media = answer?.metadata?.mediaGenerations ?? [];
check('answered by the picked model', answer?.model === MODEL, `model=${answer?.model}`);
check('no substitute', !answer?.metadata?.pickedModelFallback, 'pickedModelFallback absent');
check(
  'the audio tool ran and finished',
  media.some((item) => item.kind === 'audio' && (item.state ?? item.status) === 'completed'),
  JSON.stringify(media.map((item) => [item.kind, item.state ?? item.status])),
);
check(
  'the model answered after the tool result',
  /hello/i.test(String(answer?.content ?? '')),
  String(answer?.content ?? '').slice(0, 80),
);

const record = media[0]?.id ? await call(token, 'GET', `/audio/${media[0].id}`) : null;
const asset = record?.data?.latest?.asset ?? record?.data?.asset;
if (asset?.downloadUrl) {
  const url = new URL(asset.downloadUrl, new URL(BASE).origin);
  const download = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const mimeType = asset.mimeType.split(';')[0];
  const bytes = Buffer.from(await download.arrayBuffer());
  check('the clip downloads', download.ok && bytes.length > 0, `${bytes.length} bytes ${mimeType}`);
  const read = await call(token, 'POST', '/files/transcribe-text', {
    contentBase64: bytes.toString('base64'),
    fileName: mimeType.includes('wav') ? 'hello.wav' : 'hello.mp3',
    mimeType,
  });
  check(
    'the clip transcribes',
    read.status === 200 && /hello/i.test(String(read.data?.text ?? '')),
    `HTTP ${read.status} provider=${read.data?.provider} model=${read.data?.model} text=${String(read.data?.text ?? '').slice(0, 60)}`,
  );
} else {
  check('the clip record has a download', false, `HTTP ${record?.status}`);
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
