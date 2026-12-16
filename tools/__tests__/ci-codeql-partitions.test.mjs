import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

import {
  CONFIG_DIR,
  NOISE_IGNORES,
  checkPartitions,
  isNoise,
  loadPartitions,
  parsePartitionConfig,
  partitionFiles,
  partitionIncludes,
  patternMatches,
  trackedFiles,
} from '../affected/codeql-partitions.mjs';
import { repoPath } from '../lib/repo.mjs';

const yaml = createRequire(import.meta.url)('js-yaml');
const ciWorkflow = yaml.load(readFileSync(repoPath('.github', 'workflows', 'ci.yml'), 'utf8'));
const codeqlJob = ciWorkflow.jobs.codeql;
const partitions = loadPartitions();
const files = trackedFiles();

// ------------------------------------------------------------------ the union

test('the partitions together scan exactly what the whole-repository scan scanned', () => {
  const { problems, sizes } = checkPartitions(partitions, files);
  assert.deepEqual(problems, []);
  for (const [name, count] of Object.entries(sizes)) assert.ok(count > 0, `${name} is not empty`);
});

test('a source folder that belongs to no partition fails the guard', () => {
  const withoutOther = partitions.filter(({ name }) => name !== 'other');
  const { problems } = checkPartitions(withoutOther, files);
  assert.ok(
    problems.some((problem) => /^tools\/.* in no partition/u.test(problem)),
    'tools/ would be dropped',
  );
  assert.ok(
    problems.some((problem) => /^apps\/claw-file-service\/.* in no partition/u.test(problem)),
  );
});

test('a new folder, a new service and a root file land in a partition without any edit', () => {
  const added = [
    'brand-new-folder/a.ts',
    'apps/claw-brand-new-service/src/main.ts',
    'new-root-file.mjs',
  ];
  const { problems } = checkPartitions(partitions, [...files, ...added]);
  assert.deepEqual(problems, []);
  for (const file of added) {
    assert.deepEqual(
      partitions.filter((partition) => partitionIncludes(partition, file)).map(({ name }) => name),
      ['other'],
      `${file} is scanned, by the complement partition`,
    );
  }
});

test('a file scanned twice, or a partition without the shared packages, fails the guard', () => {
  const twice = partitions.map((partition) =>
    partition.name === 'other' ? { ...partition, pathsIgnore: NOISE_IGNORES } : partition,
  );
  assert.ok(checkPartitions(twice, files).problems.some((p) => /scanned by .* and /u.test(p)));

  const blind = partitions.map((partition) =>
    partition.name === 'frontend'
      ? { ...partition, paths: partition.paths.filter((p) => p !== 'packages') }
      : partition,
  );
  const { problems } = checkPartitions(blind, files);
  assert.ok(problems.some((p) => /frontend: does not include the shared folder packages/u.test(p)));
  assert.ok(problems.some((p) => /^packages\/.* a shared file that only/u.test(p)));
});

test('every partition keeps the ignores of the old config', () => {
  for (const partition of partitions) {
    for (const ignore of NOISE_IGNORES)
      assert.ok(partition.pathsIgnore.includes(ignore), `${partition.name} ${ignore}`);
  }
  const dropped = partitions.map((p) => ({ ...p, pathsIgnore: p.pathsIgnore.slice(1) }));
  assert.ok(checkPartitions(dropped, files).problems.some((p) => /lost the old ignore/u.test(p)));
  assert.ok(isNoise('apps/x/node_modules/y/index.js'));
  assert.ok(isNoise('apps/x/src/generated/prisma/client.ts'));
  assert.ok(!isNoise('apps/x/src/generated-docs/a.ts'));
});

// ------------------------------------------------------------------ the config files

test('the small reader agrees with js-yaml on every partition config', () => {
  for (const file of partitionFiles()) {
    const text = readFileSync(repoPath(CONFIG_DIR, file), 'utf8');
    const reference = yaml.load(text);
    const parsed = parsePartitionConfig(text);
    assert.deepEqual(parsed.paths, reference.paths ?? [], file);
    assert.deepEqual(parsed.pathsIgnore, reference['paths-ignore'] ?? [], file);
    assert.equal(parsed.name, reference.name, file);
    assert.deepEqual(
      Object.keys(reference).sort(),
      ['name', 'paths', 'paths-ignore'].filter((key) => key in reference).sort(),
      `${file} uses only the keys the guard understands (no queries, no query-filters)`,
    );
  }
});

test('the reader refuses what it does not understand instead of guessing', () => {
  assert.throws(
    () => parsePartitionConfig('queries:\n  - uses: security-extended\n'),
    /Unsupported line/u,
  );
  assert.throws(() => parsePartitionConfig('paths: [a, b]\n'), /must be a list/u);
  assert.throws(() => patternMatches('apps/*/src', 'apps/x/src/a.ts'), /Unsupported/u);
  assert.throws(() => patternMatches('./apps', 'apps/x/src/a.ts'), /Unsupported/u);
});

test('path patterns match like the old config did', () => {
  assert.ok(patternMatches('apps/claw-frontend', 'apps/claw-frontend/src/a.ts'));
  assert.ok(
    !patternMatches('apps/claw-frontend', 'apps/claw-frontend-other/src/a.ts'),
    'a folder, not a prefix of a name',
  );
  assert.ok(patternMatches('tools/x.mjs', 'tools/x.mjs'));
  assert.ok(patternMatches('**/dist/**', 'packages/p/dist/index.js'));
  assert.ok(!patternMatches('**/dist/**', 'packages/p/dist'), 'a folder named dist, not a file');
  assert.ok(patternMatches('**/src/generated/**', 'apps/a/src/generated/client/x.ts'));
  assert.ok(!patternMatches('**/src/generated/**', 'apps/a/generated/src/x.ts'));
});

// ------------------------------------------------------------------ the workflow

test('the codeql job runs one matrix entry per config, with the same suite, gate and a category of its own', () => {
  const names = partitionFiles().map((file) => file.replace(/\.yml$/u, ''));
  assert.deepEqual(
    [...codeqlJob.strategy.matrix.partition].sort(),
    names,
    'matrix and .github/codeql agree',
  );
  assert.equal(
    codeqlJob.strategy['fail-fast'],
    false,
    'one finding must not hide another partition',
  );

  const steps = codeqlJob.steps;
  const init = steps.find((step) => step.uses?.startsWith('github/codeql-action/init@'));
  const analyze = steps.find((step) => step.uses?.startsWith('github/codeql-action/analyze@'));
  assert.equal(init.with['config-file'], './.github/codeql/${{ matrix.partition }}.yml');
  assert.equal(init.with.languages, 'javascript-typescript');
  assert.equal(init.with['build-mode'], 'none');
  assert.ok(!('queries' in init.with), 'the default query suite, as before');
  assert.ok(!('config' in init.with), 'no inline config next to the config file');
  assert.equal(analyze.with.upload, 'never');
  assert.equal(analyze.with['upload-database'], false, 'no database zip and upload per partition');
  assert.equal(
    analyze.with.category,
    '/language:javascript-typescript/partition:${{ matrix.partition }}',
  );
  assert.ok(
    steps.some(
      (step) => step.run === 'node tools/security/sarif-gate.mjs "$RUNNER_TEMP/codeql-results"',
    ),
    'every partition goes through the same sarif gate',
  );
  assert.equal(
    init.uses,
    analyze.uses.replace('/analyze@', '/init@'),
    'init and analyze are the same pinned release',
  );
  assert.match(init.uses, /@[0-9a-f]{40}$/u);
});

test('a required job of its own runs the partition guard', () => {
  const step = ciWorkflow.jobs['codeql-partitions'].steps.find(
    (s) => s.run === 'node tools/affected/codeql-partitions.mjs check',
  );
  assert.ok(step, 'guard step present');
  assert.ok(ciWorkflow.jobs['ci-success'].needs.includes('codeql-partitions'));
});

// ------------------------------------------------------------------ what a partition cannot see

const toPartition = (file) => partitions.find((p) => partitionIncludes(p, file))?.name;
const SHARED_FIRST = (file) => file.startsWith('packages/');

// The relative imports that leave a partition today. Services otherwise talk over HTTP and
// RabbitMQ, which static analysis never links, and share code only through packages/**,
// which every partition holds. A new entry here is a decision to make on purpose: either
// move the files into one partition or accept that a flow across them is no longer followed.
const CROSSING_IMPORTS = [
  'auth-routing-plugin -> other', // vitest.config.ts files import the shared test setup tools/vitest/node-preset.mjs
  'chat-live-research -> other', // the same
  'frontend -> other', // the frontend typecheck script imports the compiler launcher tools/typescript/native-tsc.mjs
  'other -> auth-routing-plugin', // tools/__tests__ seed test imports apps/claw-auth-service/prisma/seed-super-admin.cjs
  'other -> chat-live-research', // tools/research-benchmark imports claw-research-service managers
  'other -> frontend', // tools/__tests__ lighthouse fixture test imports claw-frontend/scripts
];

test('only the documented relative imports cross from one partition into another', () => {
  const importPattern =
    /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']*)["']/gu;
  const crossing = new Map();
  for (const file of files) {
    if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/u.test(file) || isNoise(file)) continue;
    const from = toPartition(file);
    if (!from) continue;
    let source;
    try {
      source = readFileSync(repoPath(file), 'utf8');
    } catch {
      continue;
    }
    for (const match of source.matchAll(importPattern)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]));
      if (target.startsWith('..') || SHARED_FIRST(target)) continue;
      const to = toPartition(target) ?? toPartition(`${target}.ts`);
      if (to && to !== from) crossing.set(`${from} -> ${to}`, `${file} imports ${match[1]}`);
    }
  }
  assert.deepEqual(
    [...crossing.keys()].sort(),
    [...CROSSING_IMPORTS].sort(),
    [...crossing.values()].join('\n'),
  );
});
