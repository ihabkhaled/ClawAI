import { firstJsonObjectText } from '../first-json-object-text.utility';
import { outerJsonArrayText } from '../outer-json-array-text.utility';

/** The regexes the two lookups replaced (memory managers until 2026-11-29). */
const OLD_ARRAY = /\[[\s\S]*\]/;
const OLD_OBJECT = /\{[\s\S]*?\}/;

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

const ALPHABET = ['[', ']', '{', '}', 'a', ' ', '\n', '"', ',', ':', '1'];

function sample(random: () => number): string {
  const length = Math.floor(random() * 40);
  return Array.from({ length }, () => ALPHABET[Math.floor(random() * ALPHABET.length)] ?? 'a').join(
    '',
  );
}

describe('model reply slices', () => {
  it('match the old regexes on 10,000 generated replies', () => {
    const random = rng(1129);
    for (let index = 0; index < 10_000; index += 1) {
      const text = sample(random);
      expect({ text, array: outerJsonArrayText(text) }).toEqual({
        text,
        array: OLD_ARRAY.exec(text)?.[0] ?? null,
      });
      expect({ text, object: firstJsonObjectText(text) }).toEqual({
        text,
        object: OLD_OBJECT.exec(text)?.[0] ?? null,
      });
    }
  });

  it('read a fenced reply the way the managers need', () => {
    expect(outerJsonArrayText('Here:\n```json\n[{"type":"FACT"}]\n```')).toBe('[{"type":"FACT"}]');
    expect(firstJsonObjectText('verdict: {"verdict":"SENSITIVE"} {"x":1}')).toBe(
      '{"verdict":"SENSITIVE"}',
    );
    expect(outerJsonArrayText('] before [')).toBeNull();
    expect(firstJsonObjectText('} before {')).toBeNull();
  });

  it('stay linear on 200,000 openers with no closer', () => {
    const started = performance.now();
    expect(outerJsonArrayText('['.repeat(200_000))).toBeNull();
    expect(firstJsonObjectText('{'.repeat(200_000))).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});
