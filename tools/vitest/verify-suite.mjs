#!/usr/bin/env node
// Proves a converted workspace runs the SAME tests with the SAME results as before.
//
//   node tools/vitest/verify-suite.mjs --ws=apps/claw-image-service --ref=<commit before the conversion>
//
// 1. Reference: the vitest.config.ts of --ref (git show) is written next to the workspace as
//    vitest.reference.config.ts and run once with the JSON reporter, default file order.
// 2. Candidate: the current vitest.config.ts runs --runs times, each with a different shuffled file order
//    (--sequence.shuffle.files + a seed) and a different --maxWorkers.
// 3. Every run must have exactly the reference's set of "file > full test name" entries with the same
//    status, and the reference itself must be all green. Any difference or failure exits 1.
//
// Options: --ws (required) --tree (default: git top level) --ref (default HEAD, must be a commit whose
// vitest.config.ts is still the old one) --runs=3 --workers=1,2,4 --seed=1 --shuffle-tests
// --env-file=<KEY=VALUE file, e.g. /lab/harness/ci-test.env> --refresh (re-run the cached reference)
// --allow-red-reference --keep (keep the generated files) --config=vitest.config.ts
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const opts = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }),
);
if (!opts.ws) {
  console.error('verify-suite: --ws=<workspace path> is required');
  process.exit(2);
}
const tree = resolve(
  opts.tree ?? execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(),
);
const ws = resolve(tree, opts.ws);
const wsRel = relative(tree, ws).split('\\').join('/');
const ref = opts.ref ?? 'HEAD';
const runs = Number(opts.runs ?? 3);
const workers = String(opts.workers ?? '1,2,4')
  .split(',')
  .map(Number);
const baseSeed = Number(opts.seed ?? 1);
const configName = opts.config ?? 'vitest.config.ts';
const cacheDir = join(tmpdir(), 'vitest-verify');
mkdirSync(cacheDir, { recursive: true });

const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CI: '1' };
if (opts['env-file']) {
  for (const line of readFileSync(opts['env-file'], 'utf8').split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2];
  }
}

const vitestBin = join(
  resolve(createRequire(join(ws, 'package.json')).resolve('vitest/package.json'), '..'),
  'vitest.mjs',
);

function runVitest(label, args) {
  const outFile = join(cacheDir, `${wsRel.replaceAll('/', '_')}-${label}.json`);
  rmSync(outFile, { force: true });
  const started = Date.now();
  const p = spawnSync(
    process.execPath,
    [vitestBin, 'run', '--reporter=json', `--outputFile=${outFile}`, ...args],
    { cwd: ws, env, encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (!existsSync(outFile)) {
    console.error(
      `[${label}] no JSON report written (exit ${p.status}).\n${(p.stdout + p.stderr).slice(-3000)}`,
    );
    process.exit(1);
  }
  const json = JSON.parse(readFileSync(outFile, 'utf8'));
  return { json, seconds, exit: p.status };
}

// "relative file > full test name" -> sorted list of statuses (a name can repeat inside one file).
function digest(json) {
  const entries = new Map();
  const files = new Map();
  for (const f of json.testResults) {
    const file = relative(ws, f.name).split('\\').join('/');
    files.set(file, f.status);
    for (const t of f.assertionResults) {
      // One spec puts the current time in a test name; the clock is not a difference.
      const key = `${file} > ${t.fullName.replace(/\b1[0-9]{12}\b/gu, '<now>')}`;
      entries.set(key, [...(entries.get(key) ?? []), t.status].sort());
    }
  }
  return {
    entries,
    files,
    total: json.numTotalTests,
    failed: json.numFailedTests,
    suitesFailed: json.numFailedTestSuites,
  };
}

function compare(refDigest, d) {
  const problems = [];
  for (const [key, statuses] of refDigest.entries) {
    const got = d.entries.get(key);
    if (!got) problems.push(`MISSING  ${key}`);
    else if (got.join() !== statuses.join())
      problems.push(`STATUS   ${key}: reference ${statuses.join()} now ${got.join()}`);
  }
  for (const key of d.entries.keys())
    if (!refDigest.entries.has(key)) problems.push(`EXTRA    ${key}`);
  for (const [file] of refDigest.files) if (!d.files.has(file)) problems.push(`NO FILE  ${file}`);
  for (const [file] of d.files) if (!refDigest.files.has(file)) problems.push(`NEW FILE ${file}`);
  return problems;
}

// 1. reference from the old config
const refSha = execFileSync('git', ['-C', tree, 'rev-parse', '--short', ref], {
  encoding: 'utf8',
}).trim();
const refCache = join(cacheDir, `${wsRel.replaceAll('/', '_')}-reference-${refSha}.json`);
let refJson;
if (existsSync(refCache) && !opts.refresh) {
  refJson = JSON.parse(readFileSync(refCache, 'utf8'));
  console.log(`reference: cached from ${refSha} (${refCache})`);
} else {
  const oldConfig = execFileSync('git', ['-C', tree, 'show', `${ref}:${wsRel}/vitest.config.ts`], {
    encoding: 'utf8',
  });
  if (/tools\/vitest\/node-preset/.test(oldConfig)) {
    console.error(
      `verify-suite: ${ref}:${wsRel}/vitest.config.ts already uses the preset. Pass --ref=<commit before the conversion>.`,
    );
    process.exit(2);
  }
  const refConfigPath = join(ws, 'vitest.reference.config.ts');
  writeFileSync(refConfigPath, oldConfig);
  try {
    const r = runVitest('reference', ['--config', 'vitest.reference.config.ts']);
    console.log(`reference: ran ${refSha} config in ${r.seconds}s, exit ${r.exit}`);
    refJson = r.json;
    writeFileSync(refCache, JSON.stringify(refJson));
  } finally {
    if (!opts.keep) rmSync(refConfigPath, { force: true });
  }
}
const refDigest = digest(refJson);
console.log(
  `reference: ${refDigest.files.size} files, ${refDigest.total} tests, ${refDigest.failed} failed tests, ${refDigest.suitesFailed} failed suites`,
);
let bad = false;
if (refDigest.failed || refDigest.suitesFailed) {
  console.log('reference is NOT green (flaky or broken before the change). Failing entries:');
  for (const [k, s] of refDigest.entries) if (s.includes('failed')) console.log(`   ${k}`);
  if (!opts['allow-red-reference']) bad = true;
}

// 2. candidate runs with shuffled order and different worker counts
const stable = new Map(); // entry key -> set of statuses seen over all runs
for (let i = 0; i < runs; i++) {
  const seed = baseSeed + i;
  const w = workers[i % workers.length];
  const args = [
    '--config',
    configName,
    `--maxWorkers=${w}`,
    '--sequence.shuffle.files',
    `--sequence.seed=${seed}`,
  ];
  if (opts['shuffle-tests']) args.push('--sequence.shuffle.tests');
  const r = runVitest(`run${i + 1}`, args);
  const d = digest(r.json);
  const problems = compare(refDigest, d);
  for (const [k, s] of d.entries) stable.set(k, new Set([...(stable.get(k) ?? []), ...s]));
  const verdict = problems.length === 0 && r.exit === 0 ? 'SAME' : 'DIFFERENT';
  console.log(
    `run ${i + 1}/${runs} seed=${seed} maxWorkers=${w}: ${d.files.size} files, ${d.total} tests, ${d.failed} failed, ${r.seconds}s, exit ${r.exit} -> ${verdict}`,
  );
  if (verdict !== 'SAME') {
    bad = true;
    for (const p of problems.slice(0, 40)) console.log(`   ${p}`);
    if (problems.length > 40) console.log(`   ... ${problems.length - 40} more`);
  }
}
const flaky = [...stable].filter(([, s]) => s.size > 1);
if (flaky.length) {
  bad = true;
  console.log(`FLAKY: ${flaky.length} tests changed status between runs`);
  for (const [k, s] of flaky.slice(0, 40)) console.log(`   ${k}: ${[...s].join(',')}`);
}
console.log(
  bad
    ? 'RESULT: FAIL (not proven identical)'
    : `RESULT: PASS (${refDigest.total} tests, ${refDigest.files.size} files, ${runs} shuffled runs identical to the old config)`,
);
process.exit(bad ? 1 : 0);
