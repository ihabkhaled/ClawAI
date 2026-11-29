/**
 * Deterministic small texts for parity specs: an old regular expression and
 * its linear replacement must agree on every one. Inputs are short so the old,
 * quadratic pattern stays fast; the tokens are chosen per step so the markers
 * it reacts to collide often. A fixed seed keeps every run identical.
 */
export function generateTexts(
  tokens: readonly string[],
  count: number,
  maxTokens: number,
  seed: number,
): string[] {
  let state = seed >>> 0;
  // mulberry32: tiny, seedable, good enough to spread token choices.
  const random = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  const texts: string[] = [];
  for (let item = 0; item < count; item += 1) {
    const length = Math.floor(random() * (maxTokens + 1));
    let text = '';
    for (let position = 0; position < length; position += 1) {
      text += tokens.at(Math.floor(random() * tokens.length)) ?? '';
    }
    texts.push(text);
  }
  return texts;
}

/** The inputs on which `actual` and `expected` disagree, at most `limit` of them (for a readable failure). */
export function disagreements(
  texts: readonly string[],
  actual: (text: string) => unknown,
  expected: (text: string) => unknown,
  limit = 5,
): Array<{ input: string; actual: unknown; expected: unknown }> {
  const found: Array<{ input: string; actual: unknown; expected: unknown }> = [];
  for (const input of texts) {
    const got = actual(input);
    const want = expected(input);
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      found.push({ input, actual: got, expected: want });
      if (found.length >= limit) {
        break;
      }
    }
  }
  return found;
}

/** Wall-clock milliseconds of one call. */
export function timeOnce(run: () => unknown): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

/** `unit` repeated to exactly `length` characters. */
export function repeatTo(unit: string, length: number): string {
  return unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
}
