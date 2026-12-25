/**
 * Small generated texts for the linear-scan parity specs (2026-11-29). Each helper replaced a
 * regex that cost the square of a hostile run; the specs run the old regex and the new code on
 * thousands of short texts (short keeps the old regex fast) and on one long hostile text.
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

/** Up to `maxPieces` pieces drawn from `pieces`, joined. */
export function randomText(
  random: () => number,
  pieces: readonly string[],
  maxPieces: number,
): string {
  const count = Math.floor(random() * (maxPieces + 1));
  let text = '';
  for (let index = 0; index < count; index += 1) {
    text += pieces.at(Math.floor(random() * pieces.length)) ?? '';
  }
  return text;
}

/** `count` texts from the same generator, plus every single piece and every pair of pieces. */
export function parityCases(
  seed: number,
  pieces: readonly string[],
  maxPieces: number,
  count: number,
): string[] {
  const random = seededRandom(seed);
  const cases = [...pieces, ...pieces.flatMap((first) => pieces.map((second) => first + second))];
  for (let index = 0; index < count; index += 1) cases.push(randomText(random, pieces, maxPieces));
  return cases;
}

/**
 * CPU milliseconds of this thread. A budget on it fails on an algorithm that costs the square of the
 * input, and not on a busy machine, as a wall clock does. It does not see a child process or another
 * thread, so it is only for work that runs here.
 */
export function cpuMs(): number {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}

/** CPU time of one call, in milliseconds. */
export function elapsedMs(run: () => unknown): number {
  const started = cpuMs();
  run();
  return cpuMs() - started;
}
