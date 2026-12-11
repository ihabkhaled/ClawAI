#!/usr/bin/env node
// Live proof (2026-12-11, rules/42 item 26): a follow-up still knows what a picture showed on a model
// that cannot see, after chat-service restarts, with no second vision call. The first answer is only
// "OK" and the restart empties the in-memory store, so the second answer can only come from the
// description saved on the first answer. Local dev stack only. Restarts the local chat container.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-chat-image-follow-up.mjs
import { execFileSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const CONTAINER = process.env.LIVE_QA_CHAT_CONTAINER ?? 'claw-chat-service-1';
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const docker = (...args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

// A white picture with the word in big black block letters.
const GLYPHS = {
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
};
const pngWithWord = (word) => {
  const scale = 24;
  const margin = 48;
  const width = margin * 2 + word.length * 6 * scale;
  const height = margin * 2 + 7 * scale;
  const rows = Buffer.alloc((width + 1) * height, 255);
  for (let y = 0; y < height; y += 1) {
    rows[y * (width + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      const column = Math.floor((x - margin) / scale);
      const glyph = GLYPHS[word[Math.floor(column / 6)]];
      const row = glyph?.[Math.floor((y - margin) / scale)];
      if (row?.[column % 6] === '1') rows[y * (width + 1) + x + 1] = 0;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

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

const bytes = pngWithWord('ZEBRA');
const up = await call('POST', '/files/upload', token, {
  filename: 'sign.png',
  mimeType: 'image/png',
  sizeBytes: bytes.length,
  content: bytes.toString('base64'),
});
const fileId = up.data?.id;
if (!fileId) throw new Error(`upload failed ${up.status} ${up.data?.code}`);
for (let i = 0; i < 60; i += 1) {
  const file = await call('GET', `/files/${fileId}`, token);
  if (['COMPLETED', 'FAILED'].includes(file.data?.ingestionStatus)) break;
  await wait(3000);
}
const thread = await call('POST', '/chat-threads', token, {
  title: 'QA image follow-up',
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
    model: process.env.LIVE_QA_BLIND_MODEL ?? 'gpt-oss:120b',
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
const helperCallsSince = (since) =>
  docker('logs', '--since', since, CONTAINER)
    .split('\n')
    .filter((line) => line.includes('visionHelper {')).length;
const restartChat = async () => {
  docker('restart', CONTAINER);
  for (let i = 0; i < 100; i += 1) {
    await wait(3000);
    const state = docker('inspect', CONTAINER, '--format', '{{.State.Health.Status}}').trim();
    if (state !== 'healthy') continue;
    const probe = await call('GET', `/chat-threads/${thread.data.id}`, token).catch(() => null);
    if (probe?.status === 200) return true;
  }
  return false;
};
try {
  const beforeFirst = new Date().toISOString();
  const first = await ask('Reply with only the word OK. I will ask about this picture next.', {
    fileIds: [fileId],
  });
  check('first answer arrived', Boolean(first), String(first?.content).slice(0, 60));
  check('first answer does not name the word', !/zebra/iu.test(String(first?.content)));
  const saved = first?.metadata?.imageObservations?.find((image) => image.fileId === fileId);
  check(
    'picture description saved on the answer',
    /zebra/iu.test(String(saved?.text)),
    saved ? `by ${saved.helperProvider}/${saved.helperModel}` : 'no imageObservations',
  );
  const firstCalls = helperCallsSince(beforeFirst);
  check('first turn made a vision call', firstCalls >= 1, `${firstCalls} in the log`);
  check('chat-service restarted, in-memory store empty', await restartChat());
  const since = new Date().toISOString();
  const second = await ask(
    'Now, from that picture only: which word was written on it? Reply with the word.',
  );
  check(
    'the follow-up knows what the picture showed',
    /zebra/iu.test(String(second?.content)),
    String(second?.content).replaceAll('\n', ' ').slice(0, 200),
  );
  // The answer alone is not proof: OCR could supply the word. The delivery record is.
  const delivered = second?.metadata?.fileDelivery?.find((entry) => entry.fileId === fileId);
  check(
    'the follow-up was given the saved description',
    delivered?.mode === 'DERIVED_IMAGE_TEXT' && delivered?.helperModel === saved?.helperModel,
    `${delivered?.mode} by ${delivered?.helperProvider}/${delivered?.helperModel}`,
  );
  const helperCalls = helperCallsSince(since);
  check('no second vision call', helperCalls === 0, `${helperCalls} helper calls after restart`);
} finally {
  await call('DELETE', `/chat-threads/${thread.data.id}`, token);
  await call('DELETE', `/files/${fileId}`, token);
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
