import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Rows of one JSON Lines file, with the 1-based line each came from. */
export function readJsonLines(file) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((text, index) => ({ text: text.trim(), line: index + 1 }))
    .filter(({ text }) => text.length > 0)
    .map(({ text, line }) => {
      try {
        return { line, row: JSON.parse(text) };
      } catch {
        throw new Error(`${path.basename(file)}:${line} is not JSON`);
      }
    });
}

export function listCaseFiles(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .sort();
}

export function loadCases(dir) {
  return listCaseFiles(dir).flatMap((name) =>
    readJsonLines(path.join(dir, name)).map(({ row }) => row),
  );
}
