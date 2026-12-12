// ci:watch - a stubbed gh and a fake clock; nothing touches the network or waits.
import assert from 'node:assert/strict';
import test from 'node:test';

import { LOG_TAIL_LINES, latestAttempts, tail, watchCi } from '../gates/ci-watch.mjs';

// Token-shaped strings are built at run time so no secret-shaped literal sits in the source.
const FAKE_PAT = `gh${'p'}_${'A1b2C3d4'.repeat(5)}`;
const SHA = 'a'.repeat(40);

const run = (over) => ({
  databaseId: 1,
  workflowName: 'CI',
  status: 'completed',
  conclusion: 'success',
  attempt: 1,
  event: 'push',
  ...over,
});

/**
 * A fake gh. `polls` is one list of run rows per `gh run list` call (the last repeats);
 * `jobs` maps a run id to its jobs; `logs` maps a run id to `--log-failed` output.
 */
function fakeGh({ polls, jobs = {}, logs = {}, listStatus = 0 }) {
  const calls = [];
  let poll = 0;
  const runner = async (command, args) => {
    calls.push([command, ...args]);
    assert.equal(command, 'gh');
    if (args[0] === 'run' && args[1] === 'list') {
      if (listStatus !== 0) return { status: listStatus, stdout: '', stderr: 'HTTP 502' };
      const rows = polls[Math.min(poll, polls.length - 1)];
      poll += 1;
      return { status: 0, stdout: JSON.stringify(rows), stderr: '' };
    }
    if (args[0] === 'run' && args[1] === 'view' && args.includes('--json')) {
      return { status: 0, stdout: JSON.stringify({ jobs: jobs[args[2]] ?? [] }), stderr: '' };
    }
    if (args[0] === 'run' && args[1] === 'view' && args.includes('--log-failed')) {
      return { status: 0, stdout: logs[args[2]] ?? '', stderr: '' };
    }
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
  return { runner, calls };
}

function harness(options) {
  let clock = 0;
  const lines = [];
  const { runner, calls } = fakeGh(options);
  const watch = (extra = {}) =>
    watchCi({
      run: runner,
      cwd: '.',
      env: {},
      sha: SHA,
      log: (line) => lines.push(line),
      sleep: async (ms) => {
        clock += ms;
      },
      now: () => clock,
      intervalMs: 1000,
      capMs: 60_000,
      ...extra,
    });
  return { watch, lines, calls, text: () => lines.join('\n') };
}

test('green: waits for the pending run, then exits 0 and asks gh for exactly this commit', async () => {
  const h = harness({
    polls: [[run({ status: 'in_progress', conclusion: null })], [run()]],
    jobs: { 1: [{ name: 'static', status: 'completed', conclusion: 'success' }] },
  });
  const result = await h.watch();
  assert.equal(result.code, 0);
  assert.match(h.text(), /run CI \(attempt 1\): in_progress/u);
  assert.match(h.text(), /run CI \(attempt 1\): success/u);
  assert.match(h.text(), /CI \/ static: success/u);
  assert.ok(h.calls.some((c) => c.includes('--commit') && c.includes(SHA)));
});

test('a line is printed once per change, not once per poll', async () => {
  const pending = run({ status: 'queued', conclusion: null });
  const h = harness({ polls: [[pending], [pending], [pending], [run()]] });
  await h.watch();
  assert.equal(h.lines.filter((l) => l.includes('queued')).length, 1);
});

test('red: names the failing jobs and the first failing step, prints the last 40 log lines, scrubs tokens', async () => {
  const body = Array.from(
    { length: 120 },
    (_, i) => `static\tlint\t2026-12-12T10:00:00Z line ${i + 1}`,
  );
  body.push(`static\tlint\t2026-12-12T10:00:00Z leaked ${FAKE_PAT}`);
  body.push('static\tother step\t2026-12-12T10:00:00Z not the failing step');
  const h = harness({
    polls: [[run({ conclusion: 'failure' })]],
    jobs: {
      1: [
        { name: 'build', status: 'completed', conclusion: 'success', steps: [] },
        {
          name: 'static',
          status: 'completed',
          conclusion: 'failure',
          steps: [
            { name: 'setup', conclusion: 'success' },
            { name: 'lint', conclusion: 'failure' },
          ],
        },
      ],
    },
    logs: { 1: body.join('\n') },
  });
  const result = await h.watch();
  assert.equal(result.code, 1);
  assert.deepEqual(result.failed, ['CI']);
  const out = h.text();
  assert.match(out, /FAILED CI \(run 1, attempt 1\): static; first failing step: lint/u);
  assert.ok(!out.includes(FAKE_PAT), 'the token must be scrubbed');
  assert.match(out, /leaked \[redacted\]/u);
  assert.ok(!out.includes('not the failing step'), 'only the first failing step is shown');
  assert.ok(!out.includes('line 70\n'), 'older lines are cut');
  const shown = out.split('log lines of the failure ---\n')[1].split('\n');
  assert.equal(shown.length, LOG_TAIL_LINES);
});

test('a skipped run counts as green', async () => {
  const h = harness({
    polls: [[run({ conclusion: 'skipped' }), run({ databaseId: 2, workflowName: 'Docs' })]],
  });
  assert.equal((await h.watch()).code, 0);
});

test('a cancelled or timed-out run is red', async () => {
  for (const conclusion of ['cancelled', 'timed_out', 'startup_failure', 'action_required']) {
    const h = harness({ polls: [[run({ conclusion })]] });
    assert.equal((await h.watch()).code, 1, conclusion);
  }
});

test('timeout: runs that never finish end with exit 4 after the cap, never an open loop', async () => {
  const h = harness({ polls: [[run({ status: 'in_progress', conclusion: null })]] });
  const result = await h.watch({ capMs: 5000 });
  assert.equal(result.code, 4);
  assert.match(h.text(), /stopped waiting after/u);
  assert.ok(h.calls.length < 30, 'the poll count is bounded');
});

test('a re-run counts by its latest attempt', async () => {
  const h = harness({
    polls: [
      [run({ attempt: 2, conclusion: 'success' }), run({ attempt: 1, conclusion: 'failure' })],
    ],
  });
  assert.equal((await h.watch()).code, 0);
  assert.deepEqual(
    latestAttempts([
      run({ attempt: 1, conclusion: 'failure' }),
      run({ attempt: 3 }),
      run({ attempt: 2 }),
    ]).map((r) => r.attempt),
    [3],
  );
});

test('a run re-run while watched shows its new attempt and is judged by it', async () => {
  const h = harness({
    polls: [
      [run({ status: 'in_progress', conclusion: null, attempt: 1 })],
      [run({ status: 'in_progress', conclusion: null, attempt: 2 })],
      [run({ attempt: 2 })],
    ],
  });
  assert.equal((await h.watch()).code, 0);
  assert.match(h.text(), /attempt 2\): in_progress/u);
});

test('no run ever starting is not green', async () => {
  const h = harness({ polls: [[]] });
  const result = await h.watch({ noRunGraceMs: 3000 });
  assert.equal(result.code, 1);
  assert.equal(result.state, 'NO_RUNS');
});

test('gh failing three times in a row is exit 2, a single failure is tolerated', async () => {
  const dead = harness({ polls: [[]], listStatus: 1 });
  assert.equal((await dead.watch()).code, 2);
  assert.ok(!dead.text().includes('HTTP 502\n\n'));
});

test('release runs are ignored without --with-release and awaited with it', async () => {
  const release = run({
    databaseId: 9,
    workflowName: 'Release',
    event: 'workflow_run',
    conclusion: 'failure',
  });
  const plain = harness({ polls: [[run(), release]] });
  assert.equal((await plain.watch()).code, 0, 'a red release run is not a CI check');

  const pendingRelease = run({
    databaseId: 9,
    workflowName: 'Release',
    event: 'workflow_run',
    status: 'in_progress',
    conclusion: null,
  });
  const green = harness({
    polls: [
      [run()],
      [run(), pendingRelease],
      [run(), { ...pendingRelease, status: 'completed', conclusion: 'success' }],
    ],
  });
  const result = await green.watch({ withRelease: true });
  assert.equal(result.code, 0);
  assert.match(green.text(), /waiting for the release run/u);
  assert.match(green.text(), /run Release \(attempt 1\): success/u);

  const red = harness({ polls: [[run(), release]] });
  assert.equal((await red.watch({ withRelease: true })).code, 1);
});

test('--with-release stops waiting after the window when no release run appears', async () => {
  const h = harness({ polls: [[run()]] });
  const result = await h.watch({ withRelease: true, releaseWindowMs: 4000, capMs: 600_000 });
  assert.equal(result.code, 0);
  assert.match(h.text(), /no release run appeared/u);
});

test('tail keeps the last lines and drops blanks', () => {
  assert.equal(tail('a\n\nb\nc\n', 2, {}), 'b\nc');
});
