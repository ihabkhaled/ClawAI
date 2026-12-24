import { describe, expect, it } from 'vitest';

import { DiffType } from '../compare.enum';
import { diffSequences } from '../diff.utility';

/** A fixed pseudo-random sequence, so a failure repeats. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state;
  };
}

function lcs(a: readonly string[], b: readonly string[]): number {
  let row: number[] = Array.from({ length: b.length + 1 }, () => 0);
  for (const item of a) {
    const next = [0];
    for (const [j, other] of b.entries()) {
      next.push(item === other ? (row[j] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
}

describe('diffSequences', () => {
  it('rebuilds both sides with the fewest edits on many random pairs', () => {
    const next = random(7);
    const make = (): string[] =>
      Array.from({ length: next() % 14 }, () => 'abc'.charAt(next() % 3));
    for (let round = 0; round < 500; round += 1) {
      const a = make();
      const b = make();
      const steps = diffSequences(a, b, 100);
      const first = steps.filter((s) => s.type !== DiffType.INSERT).map((s) => a[s.first]);
      const second = steps.filter((s) => s.type !== DiffType.REMOVE).map((s) => b[s.second]);
      expect(first).toEqual(a);
      expect(second).toEqual(b);
      const edits = steps.filter((s) => s.type !== DiffType.SAME).length;
      expect(edits).toBe(a.length + b.length - 2 * lcs(a, b));
    }
  });

  it('refuses past the edit limit', () => {
    expect(() => diffSequences(['a', 'b', 'c'], ['x', 'y', 'z'], 4)).toThrow('LIMIT_EXCEEDED');
    const long = Array.from({ length: 50 }, () => 'b');
    expect(() => diffSequences(['a'], long, 4)).toThrow('LIMIT_EXCEEDED');
  });
});
