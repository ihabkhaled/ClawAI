/* oxlint-disable security/detect-object-injection -- indexes are the engine's own positions; keys are read from the object itself */
import { FileErrorCode } from '@claw/shared-types';

import { DiffType } from './compare.enum';
import { CompareError } from './compare.error';
import type { DiffStep, Hunk } from './compare.types';

function tooDifferent(maxEdits: number): never {
  throw new CompareError(FileErrorCode.LIMIT_EXCEEDED, {
    limit: 'differences',
    got: maxEdits + 1,
    max: maxEdits,
  });
}

function goesDown(row: Int32Array, offset: number, k: number, d: number): boolean {
  return k === -d || (k !== d && (row[offset + k - 1] ?? 0) < (row[offset + k + 1] ?? 0));
}

/** Myers' shortest edit script, one saved frontier per edit; stops at `maxEdits`. */
function frontiers(first: Int32Array, second: Int32Array, maxEdits: number): Int32Array[] {
  const limit = Math.min(maxEdits, first.length + second.length);
  const offset = limit + 1;
  const row = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= limit; d += 1) {
    // Entry k of the saved frontier sits at index k + d.
    trace.push(row.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = goesDown(row, offset, k, d)
        ? (row[offset + k + 1] ?? 0)
        : (row[offset + k - 1] ?? 0) + 1;
      while (x < first.length && x - k < second.length && first[x] === second[x - k]) {
        x += 1;
      }
      row[offset + k] = x;
      if (x >= first.length && x - k >= second.length) {
        return trace;
      }
    }
  }
  return tooDifferent(maxEdits);
}

function backtrack(trace: readonly Int32Array[], length: number, other: number): DiffStep[] {
  const steps: DiffStep[] = [];
  let x = length;
  let y = other;
  for (let d = trace.length - 1; d >= 0; d -= 1) {
    const row = trace[d] as Int32Array;
    const k = x - y;
    const down = goesDown(row, d, k, d);
    const previousK = down ? k + 1 : k - 1;
    const previousX = d === 0 ? 0 : (row[d + previousK] ?? 0);
    const previousY = d === 0 ? 0 : previousX - previousK;
    while (x > previousX && y > previousY) {
      x -= 1;
      y -= 1;
      steps.push({ type: DiffType.SAME, first: x, second: y });
    }
    if (d > 0) {
      const type = down ? DiffType.INSERT : DiffType.REMOVE;
      steps.push({ type, first: previousX, second: previousY });
    }
    x = previousX;
    y = previousY;
  }
  return steps.reverse();
}

/** The steps that turn `first` into `second`. Deterministic; equal items are matched exactly. */
export function diffSequences(
  first: readonly string[],
  second: readonly string[],
  maxEdits: number,
): DiffStep[] {
  if (Math.abs(first.length - second.length) > maxEdits) {
    tooDifferent(maxEdits);
  }
  const ids = new Map<string, number>();
  const intern = (item: string): number => {
    const id = ids.get(item) ?? ids.size;
    ids.set(item, id);
    return id;
  };
  const a = Int32Array.from(first, intern);
  const b = Int32Array.from(second, intern);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) {
    end += 1;
  }
  const middleA = a.subarray(start, a.length - end);
  const middleB = b.subarray(start, b.length - end);
  const middle = backtrack(frontiers(middleA, middleB, maxEdits), middleA.length, middleB.length);
  const same = (count: number, fromA: number, fromB: number): DiffStep[] =>
    Array.from({ length: count }, (_, index) => ({
      type: DiffType.SAME,
      first: fromA + index,
      second: fromB + index,
    }));
  return [
    ...same(start, 0, 0),
    ...middle.map((step) => ({ ...step, first: step.first + start, second: step.second + start })),
    ...same(end, a.length - end, b.length - end),
  ];
}

/** Runs of removals and insertions between two matches, so that they can be paired as changes. */
export function hunks(steps: readonly DiffStep[]): Hunk[] {
  const found: Hunk[] = [];
  let open: Hunk | null = null;
  for (const step of steps) {
    if (step.type === DiffType.SAME) {
      open = null;
      continue;
    }
    if (open === null) {
      open = { removed: [], inserted: [] };
      found.push(open);
    }
    if (step.type === DiffType.REMOVE) {
      open.removed.push(step.first);
    } else {
      open.inserted.push(step.second);
    }
  }
  return found;
}
