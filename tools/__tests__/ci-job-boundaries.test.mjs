// One job proves one thing (rules/23): a failure never stops or hides another
// check, and an advisory check can never hold a release.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { planPhases, runTasks } from '../affected/ci-run.mjs';
import { extractWorkspaces } from '../lib/extractors.mjs';
import { repoPath } from '../lib/repo.mjs';

const yaml = createRequire(import.meta.url)('js-yaml');
const { jobs } = yaml.load(readFileSync(repoPath('.github', 'workflows', 'ci.yml'), 'utf8'));
const REQUIRED = jobs['ci-success'].needs;
const ADVISORY = ['osv-scan', 'policy'];
const needsOf = (job) => [jobs[job].needs ?? []].flat();
// It must answer as on the runner: a broken shim can come first on PATH, and the Windows build writes CRLF.
const bashWithJq = spawnSync('bash', ['-c', 'jq -n 1'], { encoding: 'utf8' }).stdout === '1\n';

test('every job is either required or advisory, never both', () => {
  const all = Object.keys(jobs).filter((job) => job !== 'ci-success');
  assert.deepEqual([...REQUIRED, ...ADVISORY].sort(), all.sort());
  for (const job of ADVISORY) assert.equal(jobs[job]['continue-on-error'], true, job);
  for (const job of REQUIRED) {
    assert.equal(jobs[job]['continue-on-error'], undefined, `${job} is required`);
    for (const step of jobs[job].steps) assert.equal(step['continue-on-error'], undefined, job);
  }
});

test('no job waits for an advisory one', () => {
  for (const job of Object.keys(jobs)) {
    assert.deepEqual(
      needsOf(job).filter((needed) => ADVISORY.includes(needed)),
      [],
      job,
    );
  }
});

test('a check waits only for what it needs to run, never for another verdict', () => {
  const infrastructure = ['changes', 'setup'];
  const readsTestOutput = {
    'changed-lines-coverage': ['changes', 'coverage-merge', 'test', 'test-shard'],
    'coverage-merge': ['changes', 'setup', 'test-shard'],
  };
  for (const job of Object.keys(jobs).filter((name) => name !== 'ci-success')) {
    const allowed = readsTestOutput[job] ?? infrastructure;
    assert.deepEqual(
      needsOf(job).filter((needed) => !allowed.includes(needed)),
      [],
      job,
    );
  }
  // What every job waits for holds no check of its own.
  assert.deepEqual(
    jobs.changes.steps.filter((step) => step.run).map((step) => step.name),
    ['Calculate affected matrix'],
  );
});

test('one failing matrix member never cancels the others', () => {
  for (const [name, job] of Object.entries(jobs)) {
    if (job.strategy) assert.equal(job.strategy['fail-fast'], false, name);
  }
});

// A Node version change starts about 27 of these. Without a limit one hung build runs for GitHub's 6 hours, and
// nobody may push while the run is still going (rules/77 item 7).
test('an image build that hangs ends in under an hour, after the scanner has had its own time', () => {
  const job = jobs['image-scan'];
  const scan = job.steps.find((step) => step.with?.['scan-type'] === 'image');
  assert.ok(job['timeout-minutes'] <= 60, 'image-scan has no short limit');
  assert.ok(job['timeout-minutes'] >= Number.parseInt(scan.with.timeout, 10) + 20);
});

test('every suite has a job of its own', () => {
  for (const job of ['test', 'test-shard']) {
    assert.ok(
      jobs[job].steps.some((step) => /matrix\.workspace\b/u.test(JSON.stringify(step))),
      job,
    );
    assert.ok(!JSON.stringify(jobs[job]).includes('matrix.workspaces'), job);
  }
});

test('the checks of the advisory policy job do not stop each other', () => {
  const checks = jobs.policy.steps.filter((step) => step.run);
  assert.ok(checks.length >= 5);
  for (const step of checks) assert.match(step.if ?? '', /!cancelled\(\)/u, step.name);
});

// ------------------------------------------------------------------ the runner

const task = (name, code) => ({ args: ['-e', code], command: process.execPath, name });

test('every workspace runs and is reported, whatever another one does', async () => {
  const seen = [];
  const results = await runTasks(
    [
      task('first', 'console.log("first output"); process.exit(1)'),
      task('second', 'console.log("second output")'),
      { args: [], command: 'no-such-command-anywhere', name: 'third' },
      task('fourth', ''),
    ],
    { concurrency: 2, onDone: ({ name }) => seen.push(name) },
  );
  assert.deepEqual(
    results.map(({ name, ok }) => [name, ok]),
    [
      ['first', false],
      ['second', true],
      ['third', false],
      ['fourth', true],
    ],
  );
  assert.match(results[0].output, /first output[\s\S]*exit code 1/u);
  assert.equal(seen.length, 4);
});

const workspaces = extractWorkspaces();
const everyName = workspaces.map(({ name }) => name);

test('each kind plans every workspace exactly once', () => {
  for (const kind of ['lint', 'typecheck', 'build']) {
    const planned = planPhases(kind, everyName, workspaces).flatMap((phase) =>
      phase.tasks.map(({ name }) => name),
    );
    assert.deepEqual(planned.sort(), [...everyName].sort(), kind);
  }
});

test('--all runs the npm script of every workspace that has it, as `--workspaces --if-present` did', () => {
  for (const kind of ['lint', 'typecheck', 'build']) {
    const names = workspaces
      .filter(({ scripts }) => scripts.includes(kind))
      .map(({ name }) => name);
    const tasks = planPhases(kind, names, workspaces, { all: true, jobs: 8 }).flatMap(
      (phase) => phase.tasks,
    );
    assert.deepEqual(tasks.map(({ name }) => name).sort(), [...names].sort(), kind);
    for (const { args, name } of tasks) {
      assert.deepEqual(args.slice(-3), ['run', kind, `--workspace=${name}`]);
    }
  }
});

test('shared packages build first, one at a time, each after what it depends on', () => {
  const [shared, rest] = planPhases('build', everyName, workspaces);
  const order = shared.tasks.map(({ name }) => name);
  assert.equal(shared.concurrency, 1);
  assert.ok(rest.tasks.every(({ name }) => !name.startsWith('@claw/')));
  for (const { internalDeps, name } of workspaces.filter((workspace) =>
    order.includes(workspace.name),
  )) {
    for (const dependency of internalDeps.filter((dep) => order.includes(dep))) {
      assert.ok(order.indexOf(dependency) < order.indexOf(name), `${dependency} before ${name}`);
    }
  }
});

test('an unknown kind, an unknown workspace or no workspace is an error, never an empty pass', () => {
  assert.throws(() => planPhases('test', ['claw-auth-service'], workspaces), /Unknown kind/u);
  assert.throws(() => planPhases('lint', ['claw-nope'], workspaces), /Unknown workspace/u);
  const run = spawnSync(process.execPath, [repoPath('tools/affected/ci-run.mjs'), 'lint'], {
    encoding: 'utf8',
    env: { ...process.env, WORKSPACES: ' ' },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /nothing would be checked/u);
});

// ------------------------------------------------------------------ the release gate

/** Run the real `ci-success` script on a made-up set of job results. */
function releaseGate(results, outputs = {}, event = 'push') {
  const dir = mkdtempSync(join(tmpdir(), 'ci-success-'));
  try {
    const flags = {
      has_affected: 'true',
      has_sharded: 'true',
      has_whole: 'true',
      includes_chat: 'true',
    };
    const needs = Object.fromEntries(
      REQUIRED.map((job) => [job, { outputs: {}, result: results[job] ?? 'success' }]),
    );
    needs.changes.outputs = { has_dockerfiles: 'false', ...flags, ...outputs };
    const run = spawnSync('bash', ['-c', jobs['ci-success'].steps[0].run], {
      encoding: 'utf8',
      env: {
        ...process.env,
        EVENT_NAME: event,
        GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
        NEEDS: JSON.stringify(needs),
      },
    });
    return { output: run.stdout + run.stderr, passed: run.status === 0 };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}
const quiet = { 'changed-lines-coverage': 'skipped', 'image-scan': 'skipped' };

test('the release gate passes when every applicable check passed', { skip: !bashWithJq }, () => {
  const { output, passed } = releaseGate(quiet);
  assert.ok(passed, output);
  assert.match(output, /image-scan: not needed for this change/u);
});

test(
  'the release gate fails for each required check, and names every failure',
  { skip: !bashWithJq },
  () => {
    for (const job of REQUIRED) {
      for (const result of ['failure', 'cancelled']) {
        assert.equal(releaseGate({ ...quiet, [job]: result }).passed, false, `${job} ${result}`);
      }
    }
    const { output } = releaseGate({ ...quiet, build: 'failure', lint: 'failure' });
    assert.match(output, /lint ended with: failure/u);
    assert.match(output, /build ended with: failure/u);
  },
);

test('a skipped check that applies is a hole, not a pass', { skip: !bashWithJq }, () => {
  const always = REQUIRED.filter((job) => !(job in quiet));
  for (const job of always)
    assert.equal(releaseGate({ ...quiet, [job]: 'skipped' }).passed, false, job);
  assert.equal(
    releaseGate(quiet, {}, 'pull_request').passed,
    false,
    'changed lines on a pull request',
  );
  assert.equal(releaseGate(quiet, { has_dockerfiles: 'true' }).passed, false, 'image scan');
});

test('a documentation change needs no workspace job', { skip: !bashWithJq }, () => {
  const workspaceJobs = [
    'setup',
    'lint',
    'typecheck',
    'test',
    'test-shard',
    'coverage-merge',
    'build',
  ];
  const skipped = [...workspaceJobs, 'runtime-v2-coverage', 'runtime-v2-redis'].map((job) => [
    job,
    'skipped',
  ]);
  const none = {
    has_affected: 'false',
    has_sharded: 'false',
    has_whole: 'false',
    includes_chat: 'false',
  };
  const { output, passed } = releaseGate({ ...quiet, ...Object.fromEntries(skipped) }, none);
  assert.ok(passed, output);
});

test('the matrix command feeds every output the workflow reads', () => {
  const printed = execFileSync(
    process.execPath,
    [repoPath('tools/affected/index.mjs'), 'ci-matrix', '--full'],
    {
      cwd: repoPath(),
      encoding: 'utf8',
    },
  );
  const result = JSON.parse(printed);
  const script = jobs.changes.steps.find((step) => step.id === 'affected').run;
  for (const [, key] of script.matchAll(/jq -[cr] '\.(\w+)/gu)) assert.ok(key in result, key);
  const tested = [...result.testMatrix.include, ...result.shardMatrix.include].map(
    ({ workspace }) => workspace,
  );
  assert.deepEqual([...new Set(tested)].sort(), [...everyName].sort(), 'every workspace is tested');
  const built = result.buildMatrix.include.flatMap((entry) => entry.workspaces.split(' '));
  assert.deepEqual(built.sort(), [...everyName].sort(), 'every workspace is built once');
  assert.deepEqual(result.workspaces.split(' ').sort(), [...everyName].sort());
});
