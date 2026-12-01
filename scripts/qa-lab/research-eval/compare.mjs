#!/usr/bin/env node
// Baseline-versus-new report from two run directories.
//   node scripts/qa-lab/research-eval/compare.mjs --baseline <dir> --candidate <dir> [--out file.md]
import fs from 'node:fs';
import path from 'node:path';

import { buildComparison, comparabilityWarnings } from './lib/report.mjs';
import { readRun } from './lib/run-store.mjs';

function parseArgs(argv) {
  const opts = { baseline: null, candidate: null, out: null };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--baseline') opts.baseline = value;
    else if (flag === '--candidate') opts.candidate = value;
    else if (flag === '--out') opts.out = value;
    else throw new Error(`unknown flag ${flag}`);
  }
  if (!opts.baseline || !opts.candidate) throw new Error('--baseline and --candidate are required');
  return opts;
}

try {
  const opts = parseArgs(process.argv.slice(2));
  const left = readRun(opts.baseline);
  const right = readRun(opts.candidate);
  const { markdown, result } = buildComparison(left.rows, right.rows, {
    baseline: `${opts.baseline} (HEAD ${left.manifest?.head ?? '?'})`,
    candidate: `${opts.candidate} (HEAD ${right.manifest?.head ?? '?'})`,
    warnings: comparabilityWarnings(left.manifest, right.manifest),
  });
  const out = path.resolve(opts.out ?? path.join(opts.candidate, 'comparison.md'));
  fs.writeFileSync(out, markdown);
  console.log(
    `paired ${result.paired}; broke ${result.broke.length}; fixed ${result.fixed.length}; ${out}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
