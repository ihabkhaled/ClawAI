#!/usr/bin/env node
// Compares the verdicts of two probe runs: node compare.mjs <folder-a> <folder-b>
import { compareRuns, readRows } from './lib/summary.mjs';

const [a, b] = process.argv.slice(2);
if (!a || !b) {
  process.stderr.write('usage: node compare.mjs <folder-a> <folder-b>\n');
  process.exit(2);
}
const result = compareRuns(readRows(`${a}/rows.jsonl`), readRows(`${b}/rows.jsonl`));
process.stdout.write(`${result.same.length} sites identical, ${result.different.length} differ.\n`);
for (const row of result.different) {
  process.stdout.write(`  ${row.site}: ${row.aDetail}  ->  ${row.bDetail}\n`);
}
process.exitCode = result.verdictsEqual ? 0 : 1;
