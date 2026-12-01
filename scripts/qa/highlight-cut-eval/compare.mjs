// Is the difference between two evaluator runs real? Pairs the same clip (video, length, moment) in
// both reports and resamples whole three-minute stretches of each video, because neighbouring clips
// share edges and are not independent.
//
//   node compare.mjs <before.json> <after.json> [role]     (two `evaluate.mjs --json` reports)
import console from 'node:console';
import process from 'node:process';
import { readFileSync } from 'node:fs';

const BLOCK_MS = 180_000;
const ROUNDS = 5_000;
const [beforePath, afterPath, role = 'held-out'] = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(path, 'utf8')).outcomes;
const key = (clip) => `${clip.video}:${String(clip.minMs)}:${String(clip.payoffMs)}`;
const after = new Map(read(afterPath).map((clip) => [key(clip), clip]));

const MEASURES = {
  'edges: sentence end, both sources': (kinds) => kinds.filter((k) => k === 'sentence').length / 2,
  'edges: sentence end, either source': (kinds) =>
    kinds.filter((k) => k === 'sentence' || k === 'one').length / 2,
  'edges: inside a sentence': (kinds) => kinds.filter((k) => k === 'mid').length / 2,
  'clips: no edge inside a sentence': (kinds) => (kinds.includes('mid') ? 0 : 1),
};

const videos = new Map();
for (const clip of read(beforePath)) {
  const other = after.get(key(clip));
  if (clip.role !== role || other === undefined) continue;
  const blocks = videos.get(clip.video) ?? new Map();
  const block = Math.floor(clip.payoffMs / BLOCK_MS);
  blocks.set(block, [...(blocks.get(block) ?? []), [clip.kinds, other.kinds]]);
  videos.set(clip.video, blocks);
}

// A fixed seed: the same two reports always give the same interval.
let seed = 20_261_201;
const random = () => {
  seed = (seed * 48_271) % 2_147_483_647;
  return seed / 2_147_483_647;
};

/** The mean over videos of each video's mean paired difference, in percentage points. */
function difference(read, pick) {
  let total = 0;
  for (const blocks of videos.values()) {
    let sum = 0;
    let count = 0;
    for (const pairs of pick([...blocks.values()])) {
      for (const [was, is] of pairs) {
        sum += read(is) - read(was);
        count += 1;
      }
    }
    total += sum / Math.max(1, count);
  }
  return (100 * total) / videos.size;
}

console.log(`role ${role}: ${String(videos.size)} videos, after minus before, percentage points`);
for (const [name, measure] of Object.entries(MEASURES)) {
  const point = difference(measure, (blocks) => blocks);
  const draws = Array.from({ length: ROUNDS }, () =>
    difference(measure, (blocks) => blocks.map(() => blocks[Math.floor(random() * blocks.length)])),
  ).sort((a, b) => a - b);
  const low = draws[Math.floor(ROUNDS * 0.025)];
  const high = draws[Math.floor(ROUNDS * 0.975)];
  console.log(
    `  ${name.padEnd(38)} ${point.toFixed(1).padStart(5)}  95% [${low.toFixed(1)}, ${high.toFixed(1)}]`,
  );
}
