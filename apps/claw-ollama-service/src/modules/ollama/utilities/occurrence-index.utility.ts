/** Every index at which `needle` starts in `text`, in order (one pass). */
export function findOccurrences(text: string, needle: string): number[] {
  const positions: number[] = [];
  let at = text.indexOf(needle);
  while (at !== -1) {
    positions.push(at);
    at = text.indexOf(needle, at + 1);
  }
  return positions;
}

/** How many leading entries of the sorted `positions` satisfy `isBefore` (a binary search). */
function countWhile(positions: readonly number[], isBefore: (position: number) => boolean): number {
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (isBefore(positions.at(middle) ?? 0)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The first entry of the sorted `positions` that is `from` or later, or -1. */
export function firstAtOrAfter(positions: readonly number[], from: number): number {
  return positions.at(countWhile(positions, (position) => position < from)) ?? -1;
}

/** The last entry of the sorted `positions` that is `to` or earlier, or -1. */
export function lastAtOrBefore(positions: readonly number[], to: number): number {
  const count = countWhile(positions, (position) => position <= to);
  return count === 0 ? -1 : (positions.at(count - 1) ?? -1);
}
