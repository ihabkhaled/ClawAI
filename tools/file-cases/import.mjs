// Rebuilds cases/ from the research case files:
//   node tools/file-cases/import.mjs <research-cases-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { listCaseFiles, readJsonLines } from './load.mjs';
import { normaliseRow } from './normalise.mjs';
import { buildOverrides } from './overrides.mjs';
import { validateSet } from './schema.mjs';

const [source] = process.argv.slice(2);
if (source === undefined) {
  process.stderr.write('usage: node tools/file-cases/import.mjs <research-cases-dir>\n');
  process.exit(2);
}
const target = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cases');
const overrides = buildOverrides();
const unused = new Set(overrides.keys());
const files = listCaseFiles(source).map((name) => {
  const rows = readJsonLines(path.join(source, name)).map(({ line, row }) => {
    const id = `${name.replace('.jsonl', '')}:${line}`;
    unused.delete(id);
    return normaliseRow(id, row, overrides.get(id));
  });
  return { name, rows };
});

const problems = [
  ...validateSet(files.flatMap((file) => file.rows)),
  ...[...unused].map((id) => `${id}: override matches no row`),
];
if (problems.length > 0) {
  process.stderr.write(`${problems.join('\n')}\n`);
  process.exit(1);
}
mkdirSync(target, { recursive: true });
for (const { name, rows } of files) {
  writeFileSync(path.join(target, name), `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
}
const count = files.reduce((sum, file) => sum + file.rows.length, 0);
process.stdout.write(
  `wrote ${count} cases in ${files.length} files; ${overrides.size} overrides\n`,
);
