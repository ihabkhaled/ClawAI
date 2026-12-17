// ci:parity - real git in temporary repositories, a real clean export, no network.
// The headline case is the incident: a job with no install step whose script imports a package that
// only a developer machine has.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import '../lib/test-git-env.mjs';
import {
  classifyCommand,
  cleanEnv,
  exportTree,
  findBarePackageImports,
  jobInstalls,
  planJobs,
  runCiParity,
  stepAffected,
  stepInputs,
} from '../gates/ci-parity.mjs';

const ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Parity Test',
  GIT_AUTHOR_EMAIL: 'parity@example.test',
  GIT_COMMITTER_NAME: 'Parity Test',
  GIT_COMMITTER_EMAIL: 'parity@example.test',
};
const roots = [];
after(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8' }).trim();
}

/** A repository whose committed files are `files`; node_modules is present on disk but ignored. */
function fixtureRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-parity-fixture-'));
  roots.push(dir);
  sh(dir, 'init', '-q');
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
  mkdirSync(join(dir, 'node_modules', 'fakepkg'), { recursive: true });
  writeFileSync(
    join(dir, 'node_modules', 'fakepkg', 'package.json'),
    '{"name":"fakepkg","version":"1.0.0","main":"index.js"}',
  );
  writeFileSync(join(dir, 'node_modules', 'fakepkg', 'index.js'), 'module.exports = 1;\n');
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'fixture');
  return { dir, tree: sh(dir, 'rev-parse', 'HEAD:') };
}

const WORKFLOW = `name: fixture
on: push
jobs:
  no-install:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000
      - uses: actions/setup-node@0000000000000000000000000000000000000000
        with:
          node-version: 24
      - name: needs a package
        run: node script.mjs
  with-install:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000
      - uses: ./.github/actions/prepare
      - name: needs a package
        run: node script.mjs
  expressions:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        shard: [1, 2]
    steps:
      - name: matrix value
        run: node script.mjs --shard \${{ matrix.shard }}
      - name: secret in env
        run: node script.mjs
        env:
          TOKEN: \${{ secrets.TOKEN }}
      - name: pipe
        run: node script.mjs | cat
      - name: variable
        run: node script.mjs "$RUNNER_TEMP"
      - name: docker
        run: docker build .
      - name: curl
        run: curl -sSf https://example.test
      - name: multi-line
        run: |
          set -e
          node script.mjs
      - name: only on main
        if: github.ref == 'refs/heads/main'
        run: node script.mjs
`;

const IMPORTS_A_PACKAGE = `import 'fakepkg';\nconsole.log('script ran');\n`;

function dependencyFreeWorkflow(extra = '') {
  return `name: fixture
on: push
jobs:
  plain:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000
      - name: dependency free
        run: node ok.mjs${extra}
`;
}

const quiet = () => undefined;

test('the incident: a job with no install step whose script imports a package fails in a clean export', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': WORKFLOW,
    '.github/actions/prepare/action.yml': 'name: prepare\nruns:\n  using: composite\n  steps: []\n',
    'script.mjs': IMPORTS_A_PACKAGE,
  });
  // On the developer machine (node_modules present) the very same command passes: that is the trap.
  assert.equal(spawnSync(process.execPath, ['script.mjs'], { cwd: dir }).status, 0);

  const lines = [];
  const result = runCiParity({
    tree,
    mode: 'all',
    cwd: dir,
    useCache: false,
    log: (l) => lines.push(l),
  });
  assert.equal(result.ok, false);
  // The plain step fails by really running; the multi-line step of another job fails the import check.
  assert.equal(result.failures.length, 2);
  const plain = result.failures.find((f) => f.job === 'no-install');
  assert.equal(plain.step, 'needs a package');
  assert.match(plain.tail, /ERR_MODULE_NOT_FOUND/u);
  assert.match(plain.tail, /fakepkg/u);
  const multi = result.failures.find((f) => f.job === 'expressions');
  assert.match(multi.step, /multi-line \(imports of script\.mjs\)/u);
  assert.match(multi.tail, /fakepkg is imported with no install: script\.mjs/u);
  assert.match(lines.join('\n'), /no-install \/ needs a package: FAIL[\s\S]*last 40 lines/u);
});

test('the same job with a prepare step is not selected', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': WORKFLOW,
    '.github/actions/prepare/action.yml': 'name: prepare\n',
    'script.mjs': IMPORTS_A_PACKAGE,
  });
  const plan = planJobs({ tree, cwd: dir });
  assert.deepEqual(plan.map((j) => j.job).sort(), ['expressions', 'no-install']);
  assert.ok(!plan.some((j) => j.job === 'with-install'));
  assert.equal(
    jobInstalls({ steps: [{ run: 'npm ci --ignore-scripts' }] }),
    true,
    'npm ci counts as an install',
  );
  assert.equal(jobInstalls({ steps: [{ run: 'pnpm install' }] }), true);
  assert.equal(jobInstalls({ steps: [{ run: 'node x.mjs' }] }), false);
});

test('expressions, secrets, pipes, variables, docker, curl, scripts and context conditions are skipped and listed', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': WORKFLOW,
    'script.mjs': IMPORTS_A_PACKAGE,
  });
  const job = planJobs({ tree, cwd: dir }).find((j) => j.job === 'expressions');
  // Only the multi-line script is reproduced, and only as an import check of its node file.
  assert.deepEqual(
    job.steps.map((s) => s.command.kind),
    ['imports'],
  );
  assert.deepEqual(
    job.skipped.map((s) => s.step),
    [
      'matrix value',
      'secret in env',
      'pipe',
      'variable',
      'docker',
      'curl',
      'multi-line',
      'only on main',
    ],
  );
  const lines = [];
  const result = runCiParity({
    tree,
    mode: 'all',
    cwd: dir,
    useCache: false,
    log: (l) => lines.push(l),
  });
  assert.ok(result.skipped.length >= 8);
  assert.match(lines.join('\n'), /skipped \(not reproducible without CI context\)/u);
  assert.match(lines.join('\n'), /expressions: matrix value \[/u);
});

test('a dependency-free script passes, in a throwaway directory that is gone afterwards', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': dependencyFreeWorkflow(),
    'ok.mjs':
      "import { readFileSync } from 'node:fs';\nreadFileSync('ok.mjs');\nif (process.env.CI !== 'true') process.exit(3);\n",
  });
  const seen = [];
  const result = runCiParity({
    tree,
    mode: 'all',
    cwd: dir,
    useCache: false,
    log: quiet,
    exporter: (t, c) => {
      const made = exportTree(t, c);
      seen.push({
        dir: made.dir,
        hasModules: existsSync(join(made.root, 'node_modules')),
        hasGit: existsSync(join(made.root, '.git')),
        outsideRepo: !made.dir.startsWith(dir),
      });
      return made;
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.ran, 1);
  assert.equal(seen.length, 1);
  assert.deepEqual(
    { hasModules: seen[0].hasModules, hasGit: seen[0].hasGit, outsideRepo: seen[0].outsideRepo },
    { hasModules: false, hasGit: true, outsideRepo: true },
    'the export has no node_modules, has a .git like actions/checkout, and lives outside the repo',
  );
  assert.equal(existsSync(seen[0].dir), false, 'the temp export is removed');
});

test('a pass is cached by tree, so a second run on the same tree does no work', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': dependencyFreeWorkflow(),
    'ok.mjs': 'process.exit(0);\n',
  });
  const cacheFile = join(dir, '.ai', 'local', 'receipt.json');
  let execs = 0;
  const exec = () => {
    execs += 1;
    return { ok: true, status: 0, output: '', ms: 1 };
  };
  const options = { tree, mode: 'all', cwd: dir, cacheFile, log: quiet, exec };
  assert.equal(runCiParity(options).ran, 1);
  const second = runCiParity(options);
  assert.equal(second.cached, 1);
  assert.equal(second.ran, 0);
  assert.equal(execs, 1);
  assert.equal(runCiParity({ ...options, useCache: false }).ran, 1, '--no-cache runs again');
});

test('a failure is never cached', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': dependencyFreeWorkflow(),
    'ok.mjs': 'process.exit(5);\n',
  });
  const cacheFile = join(dir, 'receipt.json');
  const options = { tree, mode: 'all', cwd: dir, cacheFile, log: quiet };
  assert.equal(runCiParity(options).ok, false);
  const again = runCiParity(options);
  assert.equal(again.ok, false);
  assert.equal(again.cached, 0);
  assert.equal(again.failures[0].reason, 'exit 5');
});

test('--changed selects only steps the diff can affect', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': dependencyFreeWorkflow(),
    'ok.mjs': 'process.exit(0);\n',
  });
  const base = { tree, mode: 'changed', cwd: dir, useCache: false, log: quiet };
  const docs = runCiParity({ ...base, changed: ['docs/readme.md'] });
  assert.equal(docs.ran, 0);
  assert.equal(docs.notSelected, 1);
  assert.equal(runCiParity({ ...base, changed: ['ok.mjs'] }).ran, 1);
  assert.equal(runCiParity({ ...base, changed: ['package-lock.json'] }).ran, 1);
  assert.equal(runCiParity({ ...base, changed: ['.github/workflows/w.yml'] }).ran, 1);
  assert.equal(runCiParity({ ...base, changed: null }).ran, 1, 'no base: run everything');
  assert.equal(runCiParity({ ...base, changed: [] }).ran, 0);
});

test('stepInputs follows npm scripts, and stepAffected reads a tool directory as its input', () => {
  const scripts = {
    rehearsal: 'node --test --test-name-pattern="^x" tools/__tests__/deploy-prod.test.mjs',
    chain: 'npm run rehearsal && node scripts/a.mjs',
  };
  assert.deepEqual(stepInputs({ kind: 'npm-run', script: 'chain', args: [] }, scripts).sort(), [
    'scripts/a.mjs',
    'tools/__tests__/deploy-prod.test.mjs',
  ]);
  const command = { kind: 'node', file: 'tools/knowledge/verify.mjs', args: [] };
  assert.equal(
    stepAffected(
      { workflow: 'w.yml', command },
      ['tools/knowledge/verify.mjs'],
      ['tools/lib/x.mjs'],
    ),
    true,
  );
  assert.equal(
    stepAffected(
      { workflow: 'w.yml', command },
      ['tools/knowledge/verify.mjs'],
      ['apps/a/src/b.ts'],
    ),
    false,
  );
  assert.equal(
    stepAffected({ workflow: 'w.yml', command: { kind: 'npx' } }, [], ['docs/a.md']),
    true,
  );
});

test('classifyCommand accepts only plain npm run, npm test, node <file> and npx <bin>', () => {
  assert.deepEqual(classifyCommand('npm run knowledge:test:rehearsal'), {
    kind: 'npm-run',
    script: 'knowledge:test:rehearsal',
    args: [],
  });
  assert.equal(classifyCommand('npm test').script, 'test');
  assert.deepEqual(classifyCommand('node tools/x.mjs --check "a b"'), {
    kind: 'node',
    file: 'tools/x.mjs',
    args: ['--check', 'a b'],
  });
  assert.equal(classifyCommand('npx --yes prettier --check .').bin, 'prettier');
  for (const bad of [
    'node tools/x.mjs ${{ matrix.a }}',
    'node tools/x.mjs "$VAR"',
    'node tools/x.mjs > out.txt',
    'node a.mjs && node b.mjs',
    'docker build .',
    'curl -sSf https://x.test',
    'git push origin main',
    'gh run list',
    'bash scripts/x.sh',
    'node -e "1"',
    'npm run a\nnpm run b',
  ]) {
    assert.ok(classifyCommand(bad).skip, `${bad} must be skipped`);
  }
});

test('the per-step timeout comes from the workflow and is capped at 10 minutes', () => {
  const { dir, tree } = fixtureRepo({
    '.github/workflows/w.yml': dependencyFreeWorkflow(),
    'ok.mjs': '',
  });
  const [job] = planJobs({ tree, cwd: dir });
  assert.equal(job.steps[0].timeoutMs, 10 * 60_000, 'a 30 minute job is capped at 10');
  const short = fixtureRepo({
    '.github/workflows/w.yml': dependencyFreeWorkflow().replace(
      'timeout-minutes: 30',
      'timeout-minutes: 2',
    ),
    'ok.mjs': '',
  });
  assert.equal(planJobs({ tree: short.tree, cwd: short.dir })[0].steps[0].timeoutMs, 2 * 60_000);
});

test('the step environment is minimal: CI=true, no NODE_PATH, no tokens, no npm_ variables', () => {
  const env = cleanEnv(
    { EXTRA: '1' },
    {
      PATH: '/bin',
      NODE_PATH: '/repo/node_modules',
      GH_TOKEN: 'x',
      npm_config_cache: '/c',
      HOME: '/h',
    },
  );
  assert.deepEqual(env, { PATH: '/bin', HOME: '/h', CI: 'true', EXTRA: '1' });
});

test('the real workflows parse and every selected step is a plain command', () => {
  const tree = sh(process.cwd(), 'rev-parse', 'HEAD:');
  const plan = planJobs({ tree, cwd: process.cwd() });
  assert.ok(plan.length > 0);
  for (const job of plan) for (const step of job.steps) assert.ok(!step.run.includes('${{'));
});

test('the CI incident: a node file run inside a multi-line script must not statically import a package', () => {
  const workflow = `name: fixture
on: push
jobs:
  detect:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000
      - name: matrix
        run: |
          set -euo pipefail
          result="$(node tools/matrix.mjs --full)"
          echo "$result"
`;
  const base = { '.github/workflows/w.yml': workflow };
  // matrix.mjs reaches a package through a helper: the old gate skipped the whole step.
  const bad = fixtureRepo({
    ...base,
    'tools/matrix.mjs': "import { helper } from './helper.mjs';\nhelper();\n",
    'tools/helper.mjs': "import yaml from 'fakepkg';\nexport const helper = () => yaml;\n",
  });
  const failed = runCiParity({
    tree: bad.tree,
    mode: 'all',
    cwd: bad.dir,
    useCache: false,
    log: quiet,
  });
  assert.equal(failed.ok, false);
  assert.match(
    failed.failures[0].tail,
    /fakepkg is imported with no install: tools\/matrix\.mjs -> tools\/helper\.mjs/u,
  );

  // Built-ins, relative files and a lazy createRequire are fine.
  const good = fixtureRepo({
    ...base,
    'tools/matrix.mjs':
      "import { readFileSync } from 'node:fs';\nimport path from 'path';\nimport { helper } from './helper.mjs';\nvoid [readFileSync, path, helper];\n",
    'tools/helper.mjs':
      "import { createRequire } from 'node:module';\nexport const helper = () => createRequire(import.meta.url)('fakepkg');\n",
  });
  const passed = runCiParity({
    tree: good.tree,
    mode: 'all',
    cwd: good.dir,
    useCache: false,
    log: quiet,
  });
  assert.equal(passed.ok, true);
});

test('ci-parity and the affected-matrix entry point import no package at load time', () => {
  const root = new URL('../../', import.meta.url);
  const bare = findBarePackageImports(
    ['tools/gates/ci-parity.mjs', 'tools/affected/index.mjs'],
    fileURLToPath(root),
  );
  assert.deepEqual(bare, []);
});
