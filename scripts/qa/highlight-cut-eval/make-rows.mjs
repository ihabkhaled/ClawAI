// Builds the transcript rows and the silent seconds of one audio file exactly as SCAN and TRANSCRIBE
// would, by running the compiled product code against file-service `transcribe-chunk`. This is the
// only part of the cut evaluator that spends money (platform speech-to-text, a few cents an hour).
//
// Run it inside the claw-live-service dev container (it needs ffmpeg, file-service and the service
// token from the container's own environment; the token is never printed):
//   node make-rows.mjs <16kHz-mono.wav> <out.json> [compiled modules dir]
/* global fetch, AbortSignal */
import console from 'node:console';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [wavPath, outPath, modules = '/app/apps/claw-live-service/dist/modules'] =
  process.argv.slice(2);
if (!wavPath || !outPath) throw new Error('usage: make-rows.mjs <wav> <out.json> [modules dir]');

const load = (path) => import(pathToFileURL(`${modules}/${path}.js`).href);
const { createHighlightScanParser } = await load(
  'highlights/media/utilities/highlight-scan-parser.utility',
);
const { HIGHLIGHT_SCAN_AUDIO_FILTERS } = await load(
  'highlights/media/constants/highlight-scan.constants',
);
const chunkPlan = await load('highlights/analysis/utilities/highlight-chunk-plan.utility');
const pieceRules = await load('highlights/analysis/utilities/highlight-speech-piece.utility');
const pauseRules = await load('highlights/analysis/utilities/highlight-speech-pause.utility');
const clock = await load('highlights/analysis/utilities/highlight-piece-clock.utility');
const result = await load('highlights/analysis/utilities/highlight-transcribe-result.utility');
const stitch = await load('highlights/analysis/utilities/highlight-transcript-stitch.utility');
const { transcribeReplySchema } = await load('processing/schemas/processing.schemas');

const wav = readFileSync(wavPath);
const audio = pauseRules.readHighlightPcm(wav);
const durationMs = Math.round((audio.data.length / 2 / audio.channels / audio.sampleRate) * 1000);

const scan = spawnSync(
  'ffmpeg',
  [
    '-nostdin',
    '-hide_banner',
    '-i',
    wavPath,
    '-af',
    HIGHLIGHT_SCAN_AUDIO_FILTERS,
    '-f',
    'null',
    '-',
  ],
  { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 },
);
const parser = createHighlightScanParser(durationMs);
for (const line of scan.stderr.split('\n')) parser.push(line);
const signals = parser.signals(0);
const chunks = chunkPlan.planHighlightChunks(durationMs, chunkPlan.quietHighlightSeconds(signals));

function cutAudio(startMs, endMs) {
  const args = ['-nostdin', '-v', 'error', '-ss', String(startMs / 1000), '-t'];
  args.push(String((endMs - startMs) / 1000), '-i', wavPath, '-ac', '1', '-ar', '16000');
  args.push('-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1');
  return execFileSync('ffmpeg', args, { maxBuffer: 4 * 1024 * 1024 });
}

const cachePath = `${outPath}.cache`;
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
let calls = 0;
let spentMicroUsd = 0;

async function transcribe(bytes, requestId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(
      `${process.env.FILE_SERVICE_URL}/api/v1/internal/files/transcribe-chunk`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${process.env.INTER_SERVICE_AUTH_TOKEN}`,
          'x-request-id': requestId,
        },
        body: JSON.stringify({
          contentBase64: bytes.toString('base64'),
          mimeType: 'audio/wav',
          requestId: `${requestId}-${String(attempt)}`,
          payer: 'highlight-studio',
        }),
        signal: AbortSignal.timeout(60_000),
      },
    ).catch(() => null);
    calls += 1;
    if (response?.ok) {
      const parsed = transcribeReplySchema.safeParse(await response.json());
      if (parsed.success) {
        spentMicroUsd += parsed.data.costKnown ? parsed.data.costMicroUsd : 0;
        return parsed.data;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  return null;
}

async function hearChunk(chunk) {
  const bytes = cutAudio(chunk.startMs, chunk.endMs);
  const pauses = pauseRules.highlightWavPauses(bytes, chunk.startMs);
  const ranges = pauses === null ? [chunk] : pieceRules.planHighlightPieces(chunk, pauses);
  const heard = [];
  for (const [index, range] of ranges.entries()) {
    const seq = pieceRules.highlightPieceSeq(chunk.seq, index);
    const piece = {
      seq,
      startMs: range.startMs,
      endMs: range.endMs,
      pauses: pieceRules.highlightPiecePauses(pauses, range),
    };
    const key = `${String(range.startMs)}-${String(range.endMs)}`;
    if (!cache[key]) {
      const part = pieceRules.sliceHighlightWav(
        bytes,
        range.startMs - chunk.startMs,
        range.endMs - chunk.startMs,
      );
      const reply = await transcribe(
        ranges.length === 1 ? bytes : part,
        `qa-cut-eval-${String(seq)}`,
      );
      if (reply === null) continue;
      cache[key] = reply;
      writeFileSync(cachePath, JSON.stringify(cache));
    }
    heard.push(
      result.toHighlightTranscribeResult('qa-cut-eval', piece, cache[key], 0, piece.pauses),
    );
  }
  return { planned: ranges.length, rows: clock.withoutHighlightClockStamps(heard) };
}

const perChunk = [];
let cursor = 0;
async function worker() {
  while (cursor < chunks.length) {
    const index = cursor;
    cursor += 1;
    perChunk[index] = await hearChunk(chunks[index]);
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);

const planned = perChunk.reduce((sum, chunk) => sum + chunk.planned, 0);
const all = perChunk.flatMap((chunk) => chunk.rows).sort((a, b) => a.startMs - b.startMs);
// The same stitching `persist` does: a piece loses the words it repeats from the one before.
const rows = [];
for (const piece of all) {
  const row = { ...piece };
  delete row.cost;
  const previous = rows.at(-1);
  const text =
    previous !== undefined && previous.endMs > row.startMs
      ? stitch.trimHighlightOverlap(previous.text, row.text)
      : row.text;
  if (text !== '') rows.push({ ...row, text });
}
const silentSeconds = signals.filter((second) => second.silent).map((second) => second.second);
writeFileSync(
  outPath,
  JSON.stringify({ durationMs, silentSeconds, pieces: planned, heard: all.length, rows }),
);
console.log(
  JSON.stringify({
    wavPath,
    durationMs,
    chunks: chunks.length,
    pieces: planned,
    heard: all.length,
    calls,
    spentMicroUsd,
  }),
);
