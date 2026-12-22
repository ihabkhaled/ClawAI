import * as path from 'node:path';

/** A tar may list one path twice: the second copy keeps its bytes under a numbered name. */
export function freeName(wanted: string, taken: ReadonlySet<string>): string {
  const extension = path.extname(wanted);
  const stem = wanted.slice(0, wanted.length - extension.length);
  let candidate = wanted;
  for (let copy = 2; taken.has(candidate); copy += 1) {
    candidate = `${stem}-${String(copy)}${extension}`;
  }
  return candidate;
}
