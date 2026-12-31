// Checksums of the frozen Prisma 7 history (ADR-360), for prisma-migrations-present.test.mjs.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** sha256 of every file under `folder` except its README.md, with LF line ends as git stores them. */
export function historyHashes(folder) {
  if (!existsSync(folder)) return {};
  const entries = readdirSync(folder, { recursive: true })
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile())
    .map((path) => [relative(folder, path).split(sep).join('/'), path])
    .filter(([name]) => name !== 'README.md')
    .sort(([left], [right]) => (left < right ? -1 : 1));
  return Object.fromEntries(
    entries.map(([name, path]) => {
      // latin1 keeps every byte, so only the CR of a Windows checkout is taken out.
      const text = readFileSync(path, 'latin1').replaceAll('\r\n', '\n');
      return [name, createHash('sha256').update(text, 'latin1').digest('hex')];
    }),
  );
}

/** What differs from the recorded checksums: one line per added, edited or removed file. */
export function historyProblems(folder, expected) {
  const actual = historyHashes(folder);
  const problems = [];
  for (const name of Object.keys({ ...expected, ...actual }).sort()) {
    if (!(name in expected)) problems.push(`added ${name}`);
    else if (!(name in actual)) problems.push(`removed ${name}`);
    else if (actual[name] !== expected[name]) problems.push(`edited ${name}`);
  }
  return problems;
}
