/* oxlint-disable security/detect-object-injection -- indexes are the engine's own positions; keys are read from the object itself */
import { ChangeKind } from './compare.enum';
import type { Difference, Place, TextLine } from './compare.types';
import { diffSequences, hunks } from './diff.utility';

function place(first?: TextLine, second?: TextLine): Place {
  const page = (first ?? second)?.page;
  return {
    ...(page !== undefined && { page }),
    ...(first && { line: first.line }),
    ...(second && { secondLine: second.line }),
  };
}

function pair(first?: TextLine, second?: TextLine): Difference {
  if (first !== undefined && second !== undefined) {
    const at = place(first, second);
    return { kind: ChangeKind.CHANGED, place: at, before: first.text, after: second.text };
  }
  return first === undefined
    ? { kind: ChangeKind.ADDED, place: place(undefined, second), after: second?.text ?? '' }
    : { kind: ChangeKind.REMOVED, place: place(first), before: first.text };
}

export function compareLines(
  first: readonly TextLine[],
  second: readonly TextLine[],
  maxDifferences: number,
): Difference[] {
  const steps = diffSequences(
    first.map((line) => line.text),
    second.map((line) => line.text),
    maxDifferences * 2,
  );
  return hunks(steps).flatMap((hunk) =>
    Array.from({ length: Math.max(hunk.removed.length, hunk.inserted.length) }, (_, index) =>
      pair(first[hunk.removed[index] ?? -1], second[hunk.inserted[index] ?? -1]),
    ),
  );
}
