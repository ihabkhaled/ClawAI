// Runs the product's own word timing (the compiled manager, the aligner service and the forked
// aligner process with the model baked into the image) over the stored rows of the evaluator's
// videos, and writes the full-stop times it measured: <out>/<id>.stops.json (numbers only). Free:
// no provider call. It also prints the CPU it took, which is the cost figure in ADR-247.
//
// Run it INSIDE a live-service production image, with no network, the audio (16 kHz mono WAV, not
// kept in the repo) and these fixtures mounted:
//
//   docker run --rm --network none --cpus 2 --memory 3g \
//     -v <audio dir>:/audio:ro -v <this folder>:/eval:ro -v <out dir>:/out \
//     --entrypoint node <image> /eval/product-stops.mjs <video id> [...]
import console from 'node:console';
import process from 'node:process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync, gzipSync } from 'node:zlib';

// `HIGHLIGHT_DIST` points at another compiled copy, such as the dev container's.
const dist = process.env.HIGHLIGHT_DIST ?? '/app/dist';
createRequire(`${dist}/main.js`)('reflect-metadata');
const load = (path) => import(`${dist}/modules/highlights/analysis/${path}.js`);
const { HighlightAlignerProcessAdapter } = await load('adapters/highlight-aligner-process.adapter');
const { HighlightWordAlignerService } = await load('services/highlight-word-aligner.service');
const { HighlightWordTimingManager } = await load('managers/highlight-word-timing.manager');
const { needsHighlightWordTimes } = await load('utilities/highlight-word-timing.utility');
const { sliceHighlightWav } = await load('utilities/highlight-speech-piece.utility');

/** As one TRANSCRIBE unit sends them. */
const PIECES_A_UNIT = 3;
const { AbortController } = globalThis;
const cgroup = (file) => readFileSync(`/sys/fs/cgroup/${file}`, 'utf8');
const cpuSeconds = () => Number(/usage_usec (\d+)/u.exec(cgroup('cpu.stat'))[1]) / 1_000_000;

function asPiece(row) {
  const cost = { key: 'qa', provider: 'qa', model: null, costMicroUsd: null };
  return {
    seq: row.seq,
    startMs: row.startMs,
    endMs: row.endMs,
    text: row.text,
    language: row.language,
    isLyric: row.isLyric ?? false,
    pauses: row.pauses ?? null,
    cost: { ...cost, seconds: 1, latencyMs: 1 },
  };
}

const service = new HighlightWordAlignerService(new HighlightAlignerProcessAdapter());
const manager = new HighlightWordTimingManager(service);
const never = new AbortController().signal;
const totals = { cpuS: 0, sourceS: 0 };
for (const id of process.argv.slice(2)) {
  const source = JSON.parse(
    gunzipSync(readFileSync(`/eval/fixtures/${id}.rows.json.gz`)).toString('utf8'),
  );
  const wav = readFileSync(`/audio/${id}.wav`);
  const before = cpuSeconds();
  const stops = {};
  let wanted = 0;
  let wantedMs = 0;
  for (let at = 0; at < source.rows.length; at += PIECES_A_UNIT) {
    const pieces = source.rows.slice(at, at + PIECES_A_UNIT).map(asPiece);
    for (const piece of pieces.filter((item) => needsHighlightWordTimes(item))) {
      wanted += 1;
      wantedMs += piece.endMs - piece.startMs;
    }
    const heard = pieces.map((piece) => ({
      seq: piece.seq,
      wav: sliceHighlightWav(wav, piece.startMs, piece.endMs),
    }));
    const outcome = await manager.timed({}, id, heard, { kind: 'DONE', result: { pieces } }, never);
    for (const piece of outcome.result.pieces) {
      if (piece.wordStops) stops[piece.seq] = piece.wordStops;
    }
  }
  const cpuS = cpuSeconds() - before;
  totals.cpuS += cpuS;
  totals.sourceS += source.durationMs / 1000;
  writeFileSync(`/out/${id}.stops.json.gz`, gzipSync(JSON.stringify({ stops })));
  console.log(
    JSON.stringify({
      id,
      pieces: source.rows.length,
      wanted,
      wantedAudioShare: Number((wantedMs / source.durationMs).toFixed(3)),
      timed: Object.keys(stops).length,
      stops: Object.values(stops).reduce((sum, list) => sum + list.length, 0),
      cpuS: Number(cpuS.toFixed(1)),
      coreMinutesPerSourceHour: Number(((cpuS / (source.durationMs / 1000)) * 60).toFixed(2)),
    }),
  );
}
service.onModuleDestroy();
console.log(
  JSON.stringify({
    coreSecondsPerSourceHour: Math.round((totals.cpuS / totals.sourceS) * 3600),
    containerPeakMemoryMiB: Math.round(Number(cgroup('memory.peak')) / 1_048_576),
  }),
);
