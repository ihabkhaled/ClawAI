/* oxlint-disable security/detect-object-injection -- indexes are the engine's own positions; keys are read from the object itself */
import type { TreeValue } from '../data/data.types';
import { RawNumber } from '../data/raw-number';
import { cellText } from '../data/utilities/cell.utility';
import { isRecord } from '../data/utilities/tree.utility';
import { ChangeKind, CompareNote } from './compare.enum';
import { assertWithin } from './compare.error';
import type { Comparison, Difference, TreeWalk } from './compare.types';
import { diffSequences, hunks } from './diff.utility';

/** One spelling per value: keys sorted. `loose` reads 1 and "1" alike, for text-only sources. */
export function canonical(value: TreeValue, loose: boolean): string {
  if (value instanceof RawNumber) {
    return loose ? JSON.stringify(value.text) : value.text;
  }
  if (value instanceof Date) {
    return JSON.stringify(cellText(value));
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonical(item, loose)).join(',')}]`;
  }
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key] ?? null, loose)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(loose && value !== null ? String(value) : value);
}

function add(walk: TreeWalk, difference: Difference): void {
  walk.differences.push(difference);
  assertWithin('differences', walk.differences.length, walk.maxDifferences);
}

function child(path: string, key: string): string {
  return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}

function visit(first: TreeValue, second: TreeValue, path: string, walk: TreeWalk): void {
  const before = canonical(first, walk.loose);
  const after = canonical(second, walk.loose);
  if (before === after) {
    if (JSON.stringify(first) !== JSON.stringify(second)) {
      walk.notes.add(CompareNote.KEYS_REORDERED);
    }
    return;
  }
  if (isRecord(first) && isRecord(second)) {
    visitRecords(first, second, path, walk);
    return;
  }
  if (Array.isArray(first) && Array.isArray(second)) {
    visitLists(first, second, path, walk);
    return;
  }
  add(walk, { kind: ChangeKind.CHANGED, place: { path }, before, after });
}

function visitRecords(
  first: { [key: string]: TreeValue },
  second: { [key: string]: TreeValue },
  path: string,
  walk: TreeWalk,
): void {
  for (const [key, value] of Object.entries(first)) {
    if (Object.hasOwn(second, key)) {
      visit(value, second[key] ?? null, child(path, key), walk);
    } else {
      const place = { path: child(path, key) };
      add(walk, { kind: ChangeKind.REMOVED, place, before: canonical(value, walk.loose) });
    }
  }
  for (const [key, value] of Object.entries(second)) {
    if (!Object.hasOwn(first, key)) {
      const place = { path: child(path, key) };
      add(walk, { kind: ChangeKind.ADDED, place, after: canonical(value, walk.loose) });
    }
  }
}

function visitLists(first: TreeValue[], second: TreeValue[], path: string, walk: TreeWalk): void {
  const spell = (item: TreeValue): string => canonical(item, walk.loose);
  const steps = diffSequences(first.map(spell), second.map(spell), walk.maxDifferences * 2);
  for (const hunk of hunks(steps)) {
    const count = Math.max(hunk.removed.length, hunk.inserted.length);
    for (let index = 0; index < count; index += 1) {
      const a = hunk.removed[index];
      const b = hunk.inserted[index];
      if (a !== undefined && b !== undefined) {
        visit(first[a] ?? null, second[b] ?? null, `${path}[${String(a)}]`, walk);
      } else if (a !== undefined) {
        const place = { path: `${path}[${String(a)}]` };
        add(walk, { kind: ChangeKind.REMOVED, place, before: spell(first[a] ?? null) });
      } else if (b !== undefined) {
        const place = { path: `${path}[${String(b)}]` };
        add(walk, { kind: ChangeKind.ADDED, place, after: spell(second[b] ?? null) });
      }
    }
  }
}

export function compareTrees(
  first: TreeValue,
  second: TreeValue,
  loose: boolean,
  maxDifferences: number,
): Comparison {
  const walk: TreeWalk = { differences: [], notes: new Set(), loose, maxDifferences };
  visit(first, second, '$', walk);
  return { differences: walk.differences, notes: [...walk.notes] };
}
