// Runs the real Highlight cutter over stored transcripts and scores every clip edge against word
// times from a local speech model (ADR-247). Offline and free: no network, no model call.
//
//   node --experimental-transform-types scripts/qa/highlight-cut-eval/evaluate.mjs \
//     [--highlights <dir>] [--fixtures <dir>] [--tolerance 0.35] [--sample <n>] [--json <file>]
//     [--word-stops]
//
// `--word-stops` gives each stored row the full-stop times the product's forced aligner measured for
// it (<id>.stops.json, made by `product-stops.mjs`), as TRANSCRIBE stores them with the switch on.
//
// `--highlights` points at another copy of the `modules/highlights` sources, to compare two versions
// of the cutter on the same input. See fixtures/manifest.json for the videos and their licences.
import console from 'node:console';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

import './ts-hooks.mjs';
import { MID, ONE, SENTENCE, context, scoreEdge, truthGaps } from './score.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    highlights: { type: 'string' },
    fixtures: { type: 'string' },
    tolerance: { type: 'string', default: '0.35' },
    sample: { type: 'string', default: '0' },
    truth: { type: 'string', default: 'words' },
    'word-stops': { type: 'boolean', default: false },
    json: { type: 'string' },
  },
});
const highlights = resolve(
  values.highlights ?? join(here, '../../../apps/claw-live-service/src/modules/highlights'),
);
const fixtures = resolve(values.fixtures ?? join(here, 'fixtures'));
const tolerance = Number(values.tolerance);

const load = (path) => import(pathToFileURL(join(highlights, `${path}.ts`)).href);
const cutter = await load('selection/utilities/highlight-boundary.utility');

function readJson(path) {
  return existsSync(`${path}.gz`)
    ? JSON.parse(gunzipSync(readFileSync(`${path}.gz`)).toString('utf8'))
    : JSON.parse(readFileSync(path, 'utf8'));
}

function rowsOf(source, id) {
  if (!values['word-stops']) return source.rows;
  const { stops } = readJson(join(fixtures, `${id}.stops.json`));
  return source.rows.map((row) =>
    stops[row.seq] === undefined ? row : { ...row, wordStops: stops[row.seq] },
  );
}

/** One clip every this often, so most places in the source get a chance to be an edge. */
const MOMENT_EVERY_MS = 15_000;
const LENGTHS = [
  { minMs: 20_000, maxMs: 60_000 },
  { minMs: 30_000, maxMs: 90_000 },
  { minMs: 15_000, maxMs: 35_000 },
];

function share(part, whole) {
  return whole === 0 ? 0 : Math.round((1000 * part) / whole) / 10;
}

function emptyTally() {
  const edges = { edges: 0, sentence: 0, one: 0, clause: 0, mid: 0 };
  return { ...edges, clips: 0, bothSentence: 0, bothEither: 0, noMid: 0 };
}

function add(total, part) {
  for (const key of Object.keys(total)) total[key] += part[key];
}

function percentages(tally) {
  return {
    clips: tally.clips,
    edgesSentence: share(tally.sentence, tally.edges),
    edgesOneSource: share(tally.one, tally.edges),
    edgesClause: share(tally.clause, tally.edges),
    edgesMid: share(tally.mid, tally.edges),
    clipsBothSentence: share(tally.bothSentence, tally.clips),
    clipsBothEither: share(tally.bothEither, tally.clips),
    clipsNoMid: share(tally.noMid, tally.clips),
  };
}

/** The places the cutter calls clean, scored as a start and as an end. */
function scorePlaces(timeline, gaps) {
  const tally = { places: 0, edges: 0, sentence: 0, one: 0, clause: 0, mid: 0, points: [] };
  for (let index = 0; index + 1 < timeline.speech.length; index += 1) {
    const before = timeline.speech[index];
    const after = timeline.speech[index + 1];
    const endMs = Math.min(after.startMs, before.endMs + 300);
    const startMs = Math.max(before.endMs, after.startMs - 150);
    tally.places += 1;
    for (const ms of [startMs, endMs]) {
      tally.edges += 1;
      tally[scoreEdge(gaps, ms / 1000, tolerance)] += 1;
    }
    tally.points.push((startMs + endMs) / 2000);
  }
  return tally;
}

/** How many real sentence ends have a clean place beside them: what the cutter can choose from. */
function recall(gaps, points, durationS) {
  const real = gaps.filter(
    (gap) => gap.kind === SENTENCE && gap.from > 1 && gap.to < durationS - 1,
  );
  const found = real.filter((gap) =>
    points.some((point) => point >= gap.from - 0.6 && point <= gap.to + 0.6),
  );
  return { real: real.length, found: found.length };
}

const manifest = readJson(join(fixtures, 'manifest.json'));
const report = {
  highlights,
  tolerance,
  truth: values.truth,
  wordStops: values['word-stops'],
  videos: [],
};
const totals = new Map();
const samples = [];
const outcomes = [];

for (const video of manifest.videos) {
  const wordsPath = join(fixtures, `${video.id}.${values.truth}.json`);
  const labelsPath = join(fixtures, `${video.id}.punct.json`);
  if (!existsSync(wordsPath) && !existsSync(`${wordsPath}.gz`)) continue;
  const source = readJson(join(fixtures, `${video.id}.rows.json`));
  const { words } = readJson(wordsPath);
  const durationS = source.durationMs / 1000;
  const hasLabels =
    values.truth === 'words' && (existsSync(labelsPath) || existsSync(`${labelsPath}.gz`));
  const gaps = truthGaps(words, durationS, hasLabels ? readJson(labelsPath).labels : undefined);
  const silent = new Set(source.silentSeconds);
  const timeline = cutter.buildHighlightTimeline({
    durationMs: source.durationMs,
    signals: Array.from({ length: Math.ceil(durationS) }, (_unused, second) => ({
      second,
      silent: silent.has(second),
      cuts: 0,
    })),
    speech: rowsOf(source, video.id),
  });

  const places = scorePlaces(timeline, gaps);
  const found = recall(gaps, places.points, durationS);
  const clips = emptyTally();
  const extra = { midSpeech: 0, hard: 0, uncut: 0, offAimMs: 0, lengthMs: 0 };
  for (const { minMs, maxMs } of LENGTHS) {
    for (
      let payoffMs = 45_000;
      payoffMs < source.durationMs - 60_000;
      payoffMs += MOMENT_EVERY_MS
    ) {
      const request = {
        coreStartMs: payoffMs - 6_000,
        coreEndMs: payoffMs + 5_000,
        payoffMs,
        minMs,
        maxMs,
      };
      const cut = cutter.cutHighlightClip(timeline, request);
      if (cut === null) {
        extra.uncut += 1;
        continue;
      }
      const kinds = [cut.startMs, cut.endMs].map((ms) => scoreEdge(gaps, ms / 1000, tolerance));
      clips.clips += 1;
      outcomes.push({
        video: video.id,
        role: video.role,
        minMs,
        payoffMs,
        edgesMs: [cut.startMs, cut.endMs],
        kinds,
      });
      for (const kind of kinds) {
        clips.edges += 1;
        clips[kind] += 1;
      }
      clips.bothSentence += kinds.every((kind) => kind === SENTENCE) ? 1 : 0;
      clips.bothEither += kinds.every((kind) => kind === SENTENCE || kind === ONE) ? 1 : 0;
      clips.noMid += kinds.includes(MID) ? 0 : 1;
      extra.midSpeech += cut.midSpeech ? 1 : 0;
      extra.hard += cut.boundary === 'SOFT' ? 0 : 1;
      extra.offAimMs +=
        Math.abs(cut.startMs - (payoffMs - 8_000)) + Math.abs(cut.endMs - (payoffMs + 5_000));
      extra.lengthMs += cut.endMs - cut.startMs;
      for (const [at, ms] of [cut.startMs, cut.endMs].entries()) {
        samples.push({
          video: video.id,
          edge: at === 0 ? 'start' : 'end',
          seconds: ms / 1000,
          kind: kinds[at],
          context: context(words, ms / 1000),
        });
      }
    }
  }
  const row = {
    id: video.id,
    role: video.role,
    clips: percentages(clips),
    places: {
      count: places.places,
      sentence: share(places.sentence, places.edges),
      oneSource: share(places.one, places.edges),
      clause: share(places.clause, places.edges),
      mid: share(places.mid, places.edges),
      recallOfRealSentenceEnds: share(found.found, found.real),
    },
    cut: {
      midSpeech: extra.midSpeech,
      hard: share(extra.hard, clips.clips),
      uncut: extra.uncut,
      meanOffAimS: Math.round(extra.offAimMs / Math.max(1, clips.clips) / 100) / 10,
      meanLengthS: Math.round(extra.lengthMs / Math.max(1, clips.clips) / 100) / 10,
    },
  };
  report.videos.push(row);
  const total = totals.get(video.role) ?? { clips: emptyTally(), videos: [] };
  add(total.clips, clips);
  total.videos.push(row);
  totals.set(video.role, total);
}

const mean = (rows, read) =>
  Math.round((10 * rows.reduce((sum, row) => sum + read(row), 0)) / rows.length) / 10;
report.totals = Object.fromEntries(
  [...totals].map(([role, total]) => [
    role,
    {
      pooled: percentages(total.clips),
      meanOfVideos: {
        edgesSentence: mean(total.videos, (row) => row.clips.edgesSentence),
        edgesOneSource: mean(total.videos, (row) => row.clips.edgesOneSource),
        edgesMid: mean(total.videos, (row) => row.clips.edgesMid),
        clipsBothSentence: mean(total.videos, (row) => row.clips.clipsBothSentence),
        clipsBothEither: mean(total.videos, (row) => row.clips.clipsBothEither),
        clipsNoMid: mean(total.videos, (row) => row.clips.clipsNoMid),
      },
    },
  ]),
);

for (const row of report.videos) {
  console.log(`${row.role.padEnd(8)} ${row.id}`);
  console.log(`  clips  ${JSON.stringify(row.clips)}`);
  console.log(`  places ${JSON.stringify(row.places)}`);
  console.log(`  cut    ${JSON.stringify(row.cut)}`);
}
console.log(JSON.stringify(report.totals, null, 1));

const wanted = Number(values.sample);
if (wanted > 0) {
  // A fixed stride over distinct edges: the same sample every run.
  const distinct = [
    ...new Map(samples.map((s) => [`${s.video}:${s.edge}:${s.seconds}`, s])).values(),
  ];
  const stride = Math.max(1, Math.floor(distinct.length / wanted));
  for (const [index, sample] of distinct.entries()) {
    if (index % stride !== 0) continue;
    console.log(
      `${sample.video} ${sample.edge} ${sample.seconds.toFixed(2)} [${sample.kind}] ${sample.context}`,
    );
  }
}
// `compare.mjs` pairs the clips of two runs, so each clip's result is kept.
if (values.json)
  writeFileSync(values.json, `${JSON.stringify({ ...report, outcomes }, null, 1)}\n`);
