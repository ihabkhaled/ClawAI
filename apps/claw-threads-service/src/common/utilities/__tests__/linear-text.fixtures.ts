/**
 * Small generated texts for the linear-scan parity specs (2026-11-29). Each scan replaced a regex
 * that cost the square of a hostile run; the specs run the old regex and the new code on thousands
 * of short texts (short keeps the old regex fast) and time the new code on one long hostile text.
 * A seeded generator makes every failing case replayable.
 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Every single piece, every pair of pieces, then `count` texts of up to `maxPieces` pieces. */
export function parityCases(
  seed: number,
  pieces: readonly string[],
  maxPieces: number,
  count: number,
): string[] {
  const random = seededRandom(seed);
  const cases = [...pieces, ...pieces.flatMap((first) => pieces.map((second) => first + second))];
  for (let index = 0; index < count; index += 1) {
    const size = Math.floor(random() * (maxPieces + 1));
    let text = '';
    for (let piece = 0; piece < size; piece += 1) {
      text += pieces.at(Math.floor(random() * pieces.length)) ?? '';
    }
    cases.push(text);
  }
  return cases;
}

/** Wall time of one call, in milliseconds. */
export function elapsedMs(run: () => unknown): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}
