import { CONTROL_CHARS, DEFAULT_TABLE_NAME, SHEET_NAME_MAX } from '../data.constants';

/** Valid, unique spreadsheet tab names. */
export function sheetNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((name) => {
    const clean = name
      .replaceAll(CONTROL_CHARS, '')
      .replaceAll(/[[\]:*?/\\]/g, '_')
      .replaceAll(/^'+|'+$/g, '');
    const base = (clean.trim() === '' ? DEFAULT_TABLE_NAME : clean).slice(0, SHEET_NAME_MAX);
    let candidate = base;
    for (let copy = 2; seen.has(candidate.toLowerCase()); copy += 1) {
      const suffix = `_${String(copy)}`;
      candidate = `${base.slice(0, SHEET_NAME_MAX - suffix.length)}${suffix}`;
    }
    seen.add(candidate.toLowerCase());
    return candidate;
  });
}
