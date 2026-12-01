// The word-timing experiment (ADR-247): what if the transcript's full stops had exact times? The
// product's own words are aligned to a second local model's word times, and each transcript row is
// split at its own full stops with those times. The words and punctuation stay the product's; the
// cutter's rules are unchanged. Writes a second fixtures folder to score with `evaluate.mjs`.
//
//   node align-rows.mjs <fixtures dir> <out dir> [word-times name, default `small`]
//
// Bias to keep in mind: that model and the one behind the ground truth are both Whisper.
import console from 'node:console';
import process from 'node:process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const [fixtures, out, timing = 'small'] = process.argv.slice(2);
if (!fixtures || !out) throw new Error('usage: align-rows.mjs <fixtures dir> <out dir> [name]');

/** A row's words are looked for this far outside the row. */
const SEARCH_MS = 1_500;
/** A split closer than this to a row edge is the row edge itself. */
const MIN_PART_MS = 200;
/** A pause this far outside a part still tells where its voice starts or stops. */
const PAUSE_REACH_MS = 600;
const SENTENCE_END = /[.?!…]["'”’)\]]*$/u;

const normal = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const readJson = (path) => JSON.parse(gunzipSync(readFileSync(`${path}.gz`)).toString('utf8'));

/** Longest common subsequence: which word of `a` is which word of `b`. */
function matches(a, b) {
  const length = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      length[i][j] =
        a[i] === b[j] ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
    }
  }
  const pairs = new Map();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) {
      pairs.set(i, j);
      i += 1;
      j += 1;
    } else if (length[i + 1][j] >= length[i][j + 1]) i += 1;
    else j += 1;
  }
  return pairs;
}

function splitRow(row, words, count) {
  const tokens = row.text.split(/\s+/u).filter(Boolean);
  const near = words.filter(
    (word) => word.e * 1000 > row.startMs - SEARCH_MS && word.s * 1000 < row.endMs + SEARCH_MS,
  );
  const pairs = matches(
    tokens.map(normal),
    near.map((word) => normal(word.w)),
  );
  const parts = [];
  let startMs = row.startMs;
  let first = 0;
  for (let index = 0; index + 1 < tokens.length; index += 1) {
    if (!SENTENCE_END.test(tokens[index])) continue;
    const here = pairs.get(index);
    const next = pairs.get(index + 1);
    const known = here !== undefined && next === here + 1;
    const stop = known ? Math.round(near[here].e * 1000) : 0;
    const go = known ? Math.round(near[next].s * 1000) : 0;
    if (!known || stop <= startMs + MIN_PART_MS || go >= row.endMs - MIN_PART_MS || go < stop) {
      count.notAligned += 1;
      continue;
    }
    parts.push({ tokens: tokens.slice(first, index + 1), startMs, endMs: stop });
    startMs = go;
    first = index + 1;
    count.splits += 1;
  }
  parts.push({ tokens: tokens.slice(first), startMs, endMs: row.endMs });
  return parts.map((part, at) => {
    const pauses = (row.pauses ?? []).flatMap((pause) => {
      const from = Math.max(pause.startMs, part.startMs - PAUSE_REACH_MS);
      const to = Math.min(pause.endMs, part.endMs + PAUSE_REACH_MS);
      return to > from ? [{ startMs: from, endMs: to }] : [];
    });
    return {
      ...row,
      seq: row.seq * 100 + at,
      startMs: part.startMs,
      endMs: part.endMs,
      text: part.tokens.join(' '),
      pauses: row.pauses === null ? null : pauses,
    };
  });
}

mkdirSync(out, { recursive: true });
for (const file of readdirSync(fixtures)) copyFileSync(join(fixtures, file), join(out, file));
for (const { id } of JSON.parse(readFileSync(join(fixtures, 'manifest.json'), 'utf8')).videos) {
  const source = readJson(join(fixtures, `${id}.rows.json`));
  const { words } = readJson(join(fixtures, `${id}.${timing}.json`));
  const count = { splits: 0, notAligned: 0 };
  const rows = source.rows.flatMap((row) => splitRow(row, words, count));
  writeFileSync(join(out, `${id}.rows.json.gz`), gzipSync(JSON.stringify({ ...source, rows })));
  console.log(id, 'rows', source.rows.length, '->', rows.length, JSON.stringify(count));
}
