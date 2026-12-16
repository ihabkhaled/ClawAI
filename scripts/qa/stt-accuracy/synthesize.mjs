#!/usr/bin/env node
// Builds the TTS audio corpus into .clawai-lab/stt-accuracy/audio/ (git-ignored; never commit audio).
//
//   node scripts/qa/stt-accuracy/synthesize.mjs [--provider=platform|gemini|openai] [--per-language=2]
//        [--only=ar-msa,fr] [--voices=Kore,Puck] [--formats=native,mp3,webm] [--base=https://claw-ai.co/api/v1]
//
// platform (default): OUR OWN stack. There is no standalone TTS route; the only one is "Read aloud" on an
//   ASSISTANT message (POST /chat-messages/:id/speech). So each clip is: a chat turn asking the model to echo the
//   sentence, then read aloud on the reply. The reply text is checked against the reference; a reply that is not
//   the sentence is skipped (never silently scored). Voice and accent are the account's voice setting and the
//   admin's TTS_VOICE model: they cannot be chosen per clip. One voice only. Costs one chat turn plus TTS.
// gemini: direct Gemini TTS (needs GEMINI_API_KEY in the environment, never stored). Many voices, accent style prompt.
// openai: direct gpt-4o-mini-tts (OPENAI_API_KEY). Many voices, accent via `instructions`.
// Formats: native (what the provider returned), mp3 and webm (opus, voice-note like) need ffmpeg on PATH or FFMPEG_PATH.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import {
  AUDIO_DIR,
  DEFAULT_BASE,
  arg,
  call,
  ensureDir,
  findExecutable,
  loadCorpus,
  login,
  selectItems,
  sleep,
} from './lib.mjs';
import { errorRate } from './score.mjs';

const provider = arg('provider', 'platform');
const base = arg('base', DEFAULT_BASE);
const perLanguage = Number(arg('per-language', 0)) || 0;
const formats = String(arg('formats', 'native')).split(',');
// Only looked for when a conversion is asked for, and only by absolute path: a file planted in the working
// folder must never run. The converter gets no API keys or passwords in its environment.
const namedFfmpeg = process.env.FFMPEG_PATH ?? '';
const needsFfmpeg = formats.some((f) => f !== 'native');
const ffmpeg = !needsFfmpeg
  ? null
  : isAbsolute(namedFfmpeg)
    ? namedFfmpeg
    : findExecutable('ffmpeg');
const toolEnv = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };
const hasFfmpeg = ffmpeg !== null && spawnSync(ffmpeg, ['-version'], { env: toolEnv }).status === 0;
const GEMINI_VOICES = ['Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir', 'Leda'];
const OPENAI_VOICES = ['alloy', 'echo', 'nova', 'onyx', 'shimmer', 'fable'];

ensureDir(AUDIO_DIR);
const items = selectItems(loadCorpus(), perLanguage, arg('only', ''));
const manifest = [];

function wavFromPcm(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function save(item, voice, bytes, ext) {
  const written = [];
  const stem = `${item.id}__${voice}`;
  const nativePath = resolve(AUDIO_DIR, `${stem}.${ext}`);
  writeFileSync(nativePath, bytes);
  if (formats.includes('native')) written.push(`${stem}.${ext}`);
  const dir = mkdtempSync(resolve(tmpdir(), 'stt-'));
  try {
    for (const target of formats.filter((f) => f !== 'native' && f !== ext)) {
      if (!hasFfmpeg) {
        console.log(`  skip ${target}: ffmpeg not found (set FFMPEG_PATH)`);
        continue;
      }
      const args =
        target === 'webm'
          ? ['-c:a', 'libopus', '-b:a', '24k', '-ar', '48000']
          : ['-c:a', 'libmp3lame', '-b:a', '64k'];
      const out = `${stem}.${target}`;
      const r = spawnSync(
        ffmpeg,
        [
          '-y',
          '-loglevel',
          'error',
          '-i',
          nativePath,
          '-ac',
          '1',
          ...args,
          resolve(AUDIO_DIR, out),
        ],
        { env: toolEnv },
      );
      if (r.status === 0) written.push(out);
      else console.log(`  convert to ${target} failed`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (!formats.includes('native') && !written.includes(`${stem}.${ext}`))
    rmSync(nativePath, { force: true });
  manifest.push({ id: item.id, voice, provider, files: written });
  return written;
}

async function viaGemini(item, voice) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const model = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${item.styleHint} Say exactly: ${item.reference}` }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
    },
  );
  const data = await res.json().catch(() => null);
  const b64 = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
  if (!res.ok || !b64) throw new Error(`gemini tts HTTP ${res.status}`);
  return { bytes: wavFromPcm(Buffer.from(b64, 'base64')), ext: 'wav' };
}

async function viaOpenAi(item, voice) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
      voice,
      input: item.reference,
      instructions: item.styleHint,
      response_format: 'mp3',
    }),
  });
  if (!res.ok) throw new Error(`openai tts HTTP ${res.status}`);
  return { bytes: Buffer.from(await res.arrayBuffer()), ext: 'mp3' };
}

async function viaPlatform(token, threadId, item) {
  const sent = await call(base, token, 'POST', '/chat-messages', {
    threadId,
    routingMode: 'AUTO',
    content: `Reply with exactly this text and nothing else. No quotes, no translation, no comment:\n${item.reference}`,
  });
  if (sent.status >= 300)
    throw new Error(`chat send refused: HTTP ${sent.status} ${sent.data?.code ?? ''}`);
  let answer = null;
  for (let i = 0; i < 40 && !answer; i += 1) {
    await sleep(2000);
    const page = await call(base, token, 'GET', `/chat-messages/thread/${threadId}?limit=3`);
    const top = (page.data?.data ?? [])[0];
    if (top?.role === 'ASSISTANT' && !['STREAMING', 'PENDING'].includes(top.status) && top.content)
      answer = top;
  }
  if (!answer) throw new Error('no assistant reply in time');
  const echo = errorRate(item.reference, answer.content, item.language);
  if (echo.rate > 0.05)
    throw new Error(
      `reply is not the sentence (echo ${(echo.rate * 100).toFixed(0)}% off): clip skipped`,
    );
  let state = await call(base, token, 'POST', `/chat-messages/${answer.id}/speech`);
  if (state.status === 403)
    throw new Error(
      `read aloud refused: HTTP 403 ${state.data?.code ?? ''} (plan or availability)`,
    );
  for (let i = 0; i < 45 && state.data?.status === 'GENERATING'; i += 1) {
    await sleep(2000);
    state = await call(base, token, 'GET', `/chat-messages/${answer.id}/speech`);
  }
  const seg = state.data?.segments?.[0];
  if (!seg || !['READY', 'PARTIAL'].includes(state.data?.status))
    throw new Error(
      `read aloud ended ${state.status} ${state.data?.status} ${state.data?.errorCode ?? ''}`,
    );
  const file = await fetch(`${base}/files/download/${encodeURIComponent(seg.fileId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!file.ok) throw new Error(`audio download HTTP ${file.status}`);
  const mime = seg.mimeType || file.headers.get('content-type') || '';
  return {
    bytes: Buffer.from(await file.arrayBuffer()),
    ext: mime.includes('wav') ? 'wav' : 'mp3',
  };
}

let ok = 0;
const failures = [];
let token = null,
  threadId = null;
if (provider === 'platform') {
  token = await login(base);
  const t = await call(base, token, 'POST', '/chat-threads', {
    title: 'stt-accuracy tts corpus',
    routingMode: 'AUTO',
  });
  threadId = t.data?.id;
  if (!threadId) throw new Error(`could not open a thread: HTTP ${t.status}`);
}
for (const item of items) {
  const voices =
    provider === 'platform'
      ? ['platform-default']
      : arg('voices', '')
        ? String(arg('voices')).split(',')
        : (provider === 'gemini' ? GEMINI_VOICES : OPENAI_VOICES).slice(0, 2);
  for (const voice of voices) {
    try {
      const r =
        provider === 'platform'
          ? await viaPlatform(token, threadId, item)
          : provider === 'gemini'
            ? await viaGemini(item, voice)
            : await viaOpenAi(item, voice);
      const files = save(item, voice, r.bytes, r.ext);
      ok += 1;
      console.log(`ok   ${item.id} ${voice} -> ${files.join(', ') || '(none kept)'}`);
    } catch (e) {
      failures.push({ id: item.id, voice, error: String(e.message).slice(0, 160) });
      console.log(`FAIL ${item.id} ${voice}: ${String(e.message).slice(0, 160)}`);
      if (/read aloud refused|login refused|chat send refused/.test(String(e.message))) {
        console.log('Stopping: the route refused, further clips would fail the same way.');
        break;
      }
    }
    await sleep(1000);
  }
  if (failures.length && /refused/.test(failures.at(-1).error)) break;
}
writeFileSync(
  resolve(AUDIO_DIR, 'manifest.json'),
  JSON.stringify(
    { provider, createdAt: new Date().toISOString(), clips: manifest, failures },
    null,
    1,
  ),
);
console.log(
  `done: ${ok} clips, ${failures.length} failures, manifest in .clawai-lab/stt-accuracy/audio/manifest.json`,
);
if (!existsSync(resolve(AUDIO_DIR, 'manifest.json'))) process.exit(1);
