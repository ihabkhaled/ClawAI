/**
 * Inputs for parity tests: a linear rewrite must answer exactly as the regular
 * expression it replaced. Short inputs keep the old pattern fast; a fixed seed
 * means every run sees the same texts, so a failure can be replayed.
 */

/** Every text of up to `maxPieces` pieces drawn from `alphabet`. */
export function allTexts(alphabet: readonly string[], maxPieces: number): string[] {
  let level = [''];
  const texts = [''];
  for (let size = 1; size <= maxPieces; size += 1) {
    level = level.flatMap((prefix) => alphabet.map((piece) => prefix + piece));
    for (const text of level) texts.push(text);
  }
  return texts;
}

/** `count` texts of 0 to `maxPieces` pieces drawn from `alphabet` by a seeded generator. */
export function sampleTexts(
  alphabet: readonly string[],
  count: number,
  maxPieces: number,
  seed = 20_261_129,
): string[] {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  const texts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const pieces = Math.floor(next() * (maxPieces + 1));
    let text = '';
    for (let piece = 0; piece < pieces; piece += 1) {
      text += alphabet[Math.floor(next() * alphabet.length)] ?? '';
    }
    texts.push(text);
  }
  return texts;
}

/** Milliseconds `run` takes on `input`. */
export function elapsedMs(run: (input: string) => unknown, input: string): number {
  const started = performance.now();
  run(input);
  return performance.now() - started;
}
