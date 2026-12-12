import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { listSlices, removeSlice, runCli, setSlice, startSlice } from '../slice/ledger.mjs';
import { runGit } from '../slice/lib/git-run.mjs';
import {
  LedgerError,
  TRANSITIONS,
  SLICE_STATES,
  canTransition,
  emptyLedger,
  ledgerPathFor,
  lockIsStale,
  readLedger,
  updateLedger,
  validateEntry,
  validateName,
  withLedgerLock,
  writeLedgerAtomic,
} from '../slice/lib/ledger-store.mjs';
import { createSandbox } from '../slice/lib/test-repo.mjs';
import { repoPath } from '../lib/repo.mjs';

// The slice ledger is the only record of which slices exist. These tests use real git in a
// temporary sandbox (bare origin + main checkout + sibling worktrees); nothing touches the network.

const T0 = Date.parse('2026-12-12T10:00:00.000Z');
const clock =
  (ms = T0) =>
  () =>
    ms;

function entry(overrides = {}) {
  return {
    name: 'demo',
    branch: 'slice/demo',
    worktreePath: '/tmp/claw-slices/demo',
    owner: 'agent-1',
    state: 'STARTED',
    createdAt: '2026-12-12T10:00:00.000Z',
    updatedAt: '2026-12-12T10:00:00.000Z',
    prNumber: null,
    headSha: null,
    handoffNote: null,
    parkedReason: null,
    dependsOn: [],
    ...overrides,
  };
}

function ledgerWith(...entries) {
  const ledger = emptyLedger();
  for (const item of entries) ledger.slices[item.name] = item;
  return ledger;
}

/** Force a state without going through the state machine (to set up a scenario). */
function force(repo, name, patch) {
  updateLedger(ledgerPathFor(repo), (ledger) => {
    Object.assign(ledger.slices[name], patch);
  });
}

describe('names and schema', () => {
  test('slice names must be kebab-case and short', () => {
    for (const good of ['a', 'fix-login', 'step-2', 'x'.repeat(48)]) {
      assert.equal(validateName(good), null, good);
    }
    for (const bad of [
      '',
      'Fix',
      'a_b',
      'a--b',
      '-a',
      'a-',
      'a/b',
      '../x',
      'a b',
      'x'.repeat(49),
      undefined,
    ]) {
      assert.notEqual(validateName(bad), null, String(bad));
    }
  });

  test('a valid entry has no problems and every defect is named', () => {
    assert.deepEqual(validateEntry(entry()), []);
    const cases = [
      [{ state: 'DONE' }, /state/],
      [{ branch: 'slice/other' }, /branch/],
      [{ prNumber: 0 }, /prNumber/],
      [{ prNumber: '12' }, /prNumber/],
      [{ headSha: 'xyz' }, /headSha/],
      [{ createdAt: 'yesterday' }, /createdAt/],
      [{ owner: '' }, /owner/],
      [{ dependsOn: ['demo'] }, /itself/],
      [{ dependsOn: ['Bad Name'] }, /dependsOn/],
      [{ state: 'PARKED' }, /parkedReason/],
      [{ state: 'PR_OPEN' }, /prNumber/],
      [{ surprise: 1 }, /unknown field/],
    ];
    for (const [overrides, pattern] of cases) {
      const problems = validateEntry(entry(overrides));
      assert.ok(
        problems.some((p) => pattern.test(p)),
        `${JSON.stringify(overrides)} -> ${problems}`,
      );
    }
  });
});

describe('state machine', () => {
  const legal = [
    ['STARTED', 'CHECKED'],
    ['CHECKED', 'LANDED_BRANCH'],
    ['LANDED_BRANCH', 'PR_OPEN'],
    ['PR_OPEN', 'MERGED'],
    ['STARTED', 'PARKED'],
    ['PARKED', 'STARTED'],
    ['PR_OPEN', 'LANDED_BRANCH'],
    ['STARTED', 'ABANDONED'],
    ['STARTED', 'STARTED'],
  ];
  const illegal = [
    ['STARTED', 'MERGED'],
    ['STARTED', 'PR_OPEN'],
    ['STARTED', 'LANDED_BRANCH'],
    ['CHECKED', 'MERGED'],
    ['LANDED_BRANCH', 'MERGED'],
    ['MERGED', 'STARTED'],
    ['MERGED', 'MERGED'],
    ['ABANDONED', 'STARTED'],
    ['ABANDONED', 'ABANDONED'],
    ['MERGED', 'ABANDONED'],
  ];

  test('legal transitions pass and illegal ones are refused', () => {
    for (const [from, to] of legal) assert.equal(canTransition(from, to), true, `${from} -> ${to}`);
    for (const [from, to] of illegal)
      assert.equal(canTransition(from, to), false, `${from} -> ${to}`);
  });

  test('every state has a transition row and only names real states', () => {
    assert.deepEqual(Object.keys(TRANSITIONS).sort(), [...SLICE_STATES].sort());
    for (const targets of Object.values(TRANSITIONS)) {
      for (const target of targets) assert.ok(SLICE_STATES.includes(target));
    }
  });
});

describe('ledger file', () => {
  let sandbox;
  before(() => {
    sandbox = createSandbox();
  });
  after(() => sandbox.cleanup());

  test('a missing ledger reads as empty', () => {
    assert.deepEqual(readLedger(join(sandbox.root, 'nope', 'slices.json')), emptyLedger());
  });

  test('a write goes through a temp file and leaves no temp file behind', () => {
    const path = join(sandbox.root, 'atomic', 'slices.json');
    writeLedgerAtomic(path, ledgerWith(entry()));
    writeLedgerAtomic(path, ledgerWith(entry({ owner: 'agent-2' })));
    assert.equal(readLedger(path).slices.demo.owner, 'agent-2');
    assert.deepEqual(readdirSync(dirname(path)), ['slices.json']);
    assert.ok(readFileSync(path, 'utf8').endsWith('}\n'));
  });

  test('a write that cannot complete leaves the old ledger and no temp file', () => {
    const dir = join(sandbox.root, 'blocked');
    const path = join(dir, 'slices.json');
    mkdirSync(path, { recursive: true }); // a directory where the file should go: rename must fail
    assert.throws(() => writeLedgerAtomic(path, ledgerWith(entry())));
    assert.deepEqual(readdirSync(dir), ['slices.json']);
  });

  test('a stray temp file from a crashed writer does not disturb reads', () => {
    const path = join(sandbox.root, 'crash', 'slices.json');
    writeLedgerAtomic(path, ledgerWith(entry()));
    writeFileSync(`${path}.99999.abc.tmp`, '{"version": 1, "slices": {"half');
    assert.equal(readLedger(path).slices.demo.name, 'demo');
  });

  test('an invalid ledger is refused on write and on read, and never overwritten', () => {
    const path = join(sandbox.root, 'invalid', 'slices.json');
    writeLedgerAtomic(path, ledgerWith(entry()));
    const bad = ledgerWith(entry({ state: 'NOPE' }));
    assert.throws(() => writeLedgerAtomic(path, bad), LedgerError);
    assert.equal(readLedger(path).slices.demo.state, 'STARTED');

    const corrupt = join(sandbox.root, 'invalid', 'corrupt.json');
    writeFileSync(corrupt, '{ not json');
    assert.throws(() => readLedger(corrupt), /not valid JSON/);
    assert.throws(() => updateLedger(corrupt, () => {}), LedgerError);
    assert.equal(readFileSync(corrupt, 'utf8'), '{ not json');
  });

  test('CRLF line endings and a BOM do not break reading', () => {
    const path = join(sandbox.root, 'crlf', 'slices.json');
    mkdirSync(dirname(path), { recursive: true });
    const text = JSON.stringify(ledgerWith(entry()), null, 2).replace(/\n/g, '\r\n');
    writeFileSync(path, `${String.fromCharCode(0xfeff)}${text}\r\n`);
    assert.equal(readLedger(path).slices.demo.owner, 'agent-1');
  });

  test('the ledger path is ignored by git in this repository', () => {
    const result = runGit(['check-ignore', '-q', '.ai/local/slices.json'], { cwd: repoPath('.') });
    assert.equal(result.status, 0, '.ai/local/slices.json must be git-ignored');
  });
});

describe('ledger lock', () => {
  let sandbox;
  let path;
  before(() => {
    sandbox = createSandbox();
    path = join(sandbox.root, 'lock', 'slices.json');
    mkdirSync(dirname(path), { recursive: true });
  });
  after(() => sandbox.cleanup());

  test('the lock is held during the work and released afterwards, even on error', () => {
    withLedgerLock(path, () => assert.ok(existsSync(`${path}.lock`)));
    assert.equal(existsSync(`${path}.lock`), false);
    assert.throws(
      () =>
        withLedgerLock(path, () => {
          throw new Error('boom');
        }),
      /boom/,
    );
    assert.equal(existsSync(`${path}.lock`), false);
  });

  test('a lock held by a live process blocks others until the timeout', () => {
    withLedgerLock(path, () => {
      assert.throws(
        () => withLedgerLock(path, () => assert.fail('must not run'), { timeoutMs: 120 }),
        /locked by pid/,
      );
    });
  });

  test('a stale lock (too old) is recovered', () => {
    writeFileSync(
      `${path}.lock`,
      JSON.stringify({ pid: process.pid, host: 'other-host', createdAt: T0 - 10 * 60_000 }),
    );
    let ran = false;
    withLedgerLock(
      path,
      () => {
        ran = true;
      },
      { now: () => T0, staleMs: 60_000 },
    );
    assert.ok(ran);
    assert.equal(existsSync(`${path}.lock`), false);
  });

  test('a lock whose process is gone is recovered at once', () => {
    const child = spawnSync(process.execPath, ['-e', '0']);
    writeFileSync(
      `${path}.lock`,
      JSON.stringify({ pid: child.pid, host: sandboxHost(), createdAt: Date.now() }),
    );
    let ran = false;
    withLedgerLock(path, () => {
      ran = true;
    });
    assert.ok(ran);
  });

  test('a half-written lock file counts as stale', () => {
    writeFileSync(`${path}.lock`, '');
    let ran = false;
    withLedgerLock(path, () => {
      ran = true;
    });
    assert.ok(ran);
    assert.equal(lockIsStale(null), true);
  });

  test('updateLedger applies the change, validates it and releases the lock', () => {
    updateLedger(path, (ledger) => {
      ledger.slices.demo = entry();
    });
    assert.equal(readLedger(path).slices.demo.name, 'demo');
    assert.equal(existsSync(`${path}.lock`), false);
    assert.throws(() =>
      updateLedger(path, (ledger) => {
        ledger.slices.demo.state = 'BROKEN';
      }),
    );
    assert.equal(readLedger(path).slices.demo.state, 'STARTED');
    assert.equal(existsSync(`${path}.lock`), false);
  });
});

function sandboxHost() {
  return spawnSync(process.execPath, ['-p', "require('node:os').hostname()"], {
    encoding: 'utf8',
  }).stdout.trim();
}

describe('start, set, list, remove (real git)', () => {
  let sandbox;
  let repo;
  before(() => {
    sandbox = createSandbox();
    repo = sandbox.repo;
  });
  after(() => sandbox.cleanup());

  test('start creates the branch, the worktree and the entry from origin/main', () => {
    const made = startSlice({ repoRoot: repo, name: 'alpha', owner: 'agent-a', now: clock() });
    assert.equal(made.state, 'STARTED');
    assert.equal(made.branch, 'slice/alpha');
    assert.equal(made.createdAt, '2026-12-12T10:00:00.000Z');
    assert.ok(existsSync(join(sandbox.worktrees, 'alpha', 'README.md')));
    assert.equal(
      sandbox.git(['rev-parse', 'slice/alpha']),
      sandbox.git(['rev-parse', 'origin/main']),
    );
    assert.equal(made.headSha, sandbox.git(['rev-parse', 'origin/main']));
    assert.equal(readLedger(ledgerPathFor(repo)).slices.alpha.owner, 'agent-a');
    assert.match(sandbox.git(['worktree', 'list']), /claw-slices.alpha/);
  });

  test('start refuses a duplicate, a bad name, an unknown dependency and a taken directory', () => {
    assert.throws(() => startSlice({ repoRoot: repo, name: 'alpha' }), /already exists/);
    assert.throws(() => startSlice({ repoRoot: repo, name: 'Bad_Name' }), /kebab-case/);
    assert.throws(
      () => startSlice({ repoRoot: repo, name: 'beta', dependsOn: ['ghost'] }),
      /not in the ledger/,
    );
    mkdirSync(join(sandbox.worktrees, 'taken'), { recursive: true });
    assert.throws(() => startSlice({ repoRoot: repo, name: 'taken' }), /already exists/);
    assert.equal(sandbox.git(['branch', '--list', 'slice/beta']), '');
    assert.equal(Object.keys(readLedger(ledgerPathFor(repo)).slices).length, 1);
  });

  test('start records dependencies; a failed fetch creates nothing', () => {
    const dependent = startSlice({
      repoRoot: repo,
      name: 'beta',
      dependsOn: ['alpha'],
      fetch: false,
    });
    assert.deepEqual(dependent.dependsOn, ['alpha']);
    sandbox.git(['remote', 'set-url', 'origin', join(sandbox.root, 'missing.git')]);
    assert.throws(() => startSlice({ repoRoot: repo, name: 'gamma' }), /git fetch/);
    sandbox.git(['remote', 'set-url', 'origin', sandbox.origin]);
    assert.equal(existsSync(join(sandbox.worktrees, 'gamma')), false);
    assert.equal(sandbox.git(['branch', '--list', 'slice/gamma']), '');
    assert.equal(readLedger(ledgerPathFor(repo)).slices.gamma, undefined);
  });

  test('start can be run from inside a linked worktree and still finds the main ledger', () => {
    const code = runCli(['start', 'delta', '--no-fetch'], {
      cwd: join(sandbox.worktrees, 'alpha'),
      out: () => {},
      err: (m) => assert.fail(m),
    });
    assert.equal(code, 0);
    assert.ok(readLedger(ledgerPathFor(repo)).slices.delta);
    assert.equal(existsSync(join(sandbox.worktrees, 'alpha', '.ai')), false);
  });

  test('set walks the legal path, records the head, the PR and the clock', () => {
    sandbox.commit({ 'a.txt': 'a\n' }, 'work', join(sandbox.worktrees, 'alpha'));
    const head = sandbox.git(['rev-parse', 'slice/alpha']);
    let result = setSlice({
      repoRoot: repo,
      name: 'alpha',
      state: 'CHECKED',
      now: clock(T0 + 60_000),
    });
    assert.equal(result.state, 'CHECKED');
    assert.equal(result.headSha, head);
    assert.equal(result.updatedAt, '2026-12-12T10:01:00.000Z');
    assert.equal(result.createdAt, '2026-12-12T10:00:00.000Z');
    result = setSlice({
      repoRoot: repo,
      name: 'alpha',
      state: 'LANDED_BRANCH',
      note: 'pushed, needs review',
    });
    assert.equal(result.handoffNote, 'pushed, needs review');
    result = setSlice({ repoRoot: repo, name: 'alpha', state: 'PR_OPEN', prNumber: 41 });
    assert.equal(result.prNumber, 41);
  });

  test('set refuses illegal transitions, unknown slices and empty changes, and changes nothing', () => {
    const before = readFileSync(ledgerPathFor(repo), 'utf8');
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'beta', state: 'MERGED' }),
      /illegal transition STARTED -> MERGED/,
    );
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'beta', state: 'PR_OPEN', prNumber: 3 }),
      /illegal transition/,
    );
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'beta', state: 'FLYING' }),
      /unknown state/,
    );
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'nobody', state: 'CHECKED' }),
      /not in the ledger/,
    );
    assert.throws(() => setSlice({ repoRoot: repo, name: 'beta' }), /nothing to set/);
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'beta', state: 'PARKED' }),
      /parkedReason/,
    );
    assert.equal(readFileSync(ledgerPathFor(repo), 'utf8'), before);
  });

  test('PR_OPEN needs a PR number; MERGED waits for its dependencies', () => {
    setSlice({ repoRoot: repo, name: 'beta', state: 'CHECKED' });
    setSlice({ repoRoot: repo, name: 'beta', state: 'LANDED_BRANCH' });
    assert.throws(() => setSlice({ repoRoot: repo, name: 'beta', state: 'PR_OPEN' }), /prNumber/);
    setSlice({ repoRoot: repo, name: 'beta', state: 'PR_OPEN', prNumber: 42 });
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'beta', state: 'MERGED' }),
      /depends on alpha/,
    );
    setSlice({ repoRoot: repo, name: 'alpha', state: 'MERGED' });
    assert.equal(setSlice({ repoRoot: repo, name: 'beta', state: 'MERGED' }).state, 'MERGED');
  });

  test('a finished slice cannot be changed; parking keeps a reason and leaving it clears it', () => {
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'alpha', note: 'late note' }),
      /finished slice/,
    );
    assert.throws(
      () => setSlice({ repoRoot: repo, name: 'alpha', state: 'STARTED' }),
      /illegal transition/,
    );
    const parked = setSlice({
      repoRoot: repo,
      name: 'delta',
      state: 'PARKED',
      reason: 'waiting for the schema owner',
    });
    assert.equal(parked.parkedReason, 'waiting for the schema owner');
    const resumed = setSlice({ repoRoot: repo, name: 'delta', state: 'STARTED' });
    assert.equal(resumed.parkedReason, null);
  });

  test('list returns entries oldest first', () => {
    force(repo, 'beta', { createdAt: '2026-12-11T10:00:00.000Z' });
    force(repo, 'delta', { createdAt: '2026-12-12T11:00:00.000Z' });
    assert.deepEqual(
      listSlices({ repoRoot: repo }).map((e) => e.name),
      ['beta', 'alpha', 'delta'],
    );
  });

  test('remove refuses a slice that is not finished', () => {
    assert.throws(() => removeSlice({ repoRoot: repo, name: 'delta' }), /only MERGED or ABANDONED/);
    assert.throws(() => removeSlice({ repoRoot: repo, name: 'nobody' }), /not in the ledger/);
  });

  test('remove refuses a dirty worktree and keeps everything', () => {
    sandbox.write({ 'scratch.txt': 'unsaved' }, join(sandbox.worktrees, 'alpha'));
    assert.throws(() => removeSlice({ repoRoot: repo, name: 'alpha' }), /uncommitted changes/);
    assert.ok(existsSync(join(sandbox.worktrees, 'alpha')));
    assert.ok(readLedger(ledgerPathFor(repo)).slices.alpha);
  });

  test('remove deletes the worktree, the branch and the entry of a MERGED slice', () => {
    runGit(['clean', '-fd'], { cwd: join(sandbox.worktrees, 'alpha') });
    const result = removeSlice({ repoRoot: repo, name: 'alpha' });
    assert.deepEqual([result.removedWorktree, result.removedBranch], [true, true]);
    assert.equal(existsSync(join(sandbox.worktrees, 'alpha')), false);
    assert.equal(sandbox.git(['branch', '--list', 'slice/alpha']), '');
    assert.equal(readLedger(ledgerPathFor(repo)).slices.alpha, undefined);
  });

  test('an ABANDONED slice with commits not in main needs --force; one without does not', () => {
    startSlice({ repoRoot: repo, name: 'eps', fetch: false });
    sandbox.commit({ 'e.txt': 'e\n' }, 'unmerged work', join(sandbox.worktrees, 'eps'));
    setSlice({ repoRoot: repo, name: 'eps', state: 'ABANDONED' });
    assert.throws(
      () => removeSlice({ repoRoot: repo, name: 'eps' }),
      /not in origin\/main.*--force/,
    );
    assert.ok(existsSync(join(sandbox.worktrees, 'eps')));
    assert.equal(removeSlice({ repoRoot: repo, name: 'eps', force: true }).removedBranch, true);

    startSlice({ repoRoot: repo, name: 'zeta', fetch: false });
    setSlice({ repoRoot: repo, name: 'zeta', state: 'ABANDONED' });
    assert.equal(removeSlice({ repoRoot: repo, name: 'zeta' }).removedWorktree, true);
  });

  test('remove tolerates a worktree that was deleted by hand', () => {
    startSlice({ repoRoot: repo, name: 'eta', fetch: false });
    setSlice({ repoRoot: repo, name: 'eta', state: 'ABANDONED' });
    sandbox.git(['worktree', 'remove', '--force', join(sandbox.worktrees, 'eta')]);
    const result = removeSlice({ repoRoot: repo, name: 'eta' });
    assert.equal(result.removedWorktree, false);
    assert.equal(readLedger(ledgerPathFor(repo)).slices.eta, undefined);
  });

  test('remove refuses a worktree that sits on another branch', () => {
    startSlice({ repoRoot: repo, name: 'theta', fetch: false });
    setSlice({ repoRoot: repo, name: 'theta', state: 'ABANDONED' });
    sandbox.git(['switch', '-c', 'something-else'], join(sandbox.worktrees, 'theta'));
    assert.throws(() => removeSlice({ repoRoot: repo, name: 'theta' }), /is not on slice\/theta/);
  });
});

describe('ledger CLI', () => {
  let sandbox;
  before(() => {
    sandbox = createSandbox();
  });
  after(() => sandbox.cleanup());

  function cli(args) {
    const out = [];
    const err = [];
    const code = runCli(args, {
      cwd: sandbox.repo,
      out: (m) => out.push(m),
      err: (m) => err.push(m),
    });
    return { code, out: out.join('\n'), err: err.join('\n') };
  }

  test('start, set, list --json and remove round trip with exit code 0', () => {
    assert.equal(cli(['start', 'cli-one', '--owner', 'agent-cli']).code, 0);
    assert.equal(cli(['set', 'cli-one', '--state', 'checked']).code, 0);
    const listed = JSON.parse(cli(['list', '--json']).out);
    assert.equal(listed[0].state, 'CHECKED');
    assert.equal(listed[0].owner, 'agent-cli');
    assert.match(cli(['list']).out, /cli-one {2}CHECKED/);
    cli(['set', 'cli-one', '--state', 'ABANDONED']);
    assert.equal(cli(['remove', 'cli-one']).code, 0);
    assert.match(cli(['list']).out, /No slices/);
  });

  test('failures print "Blocked:" and exit 1; bad usage exits 2', () => {
    const illegal = cli(['set', 'cli-two', '--state', 'MERGED']);
    assert.equal(illegal.code, 1);
    assert.match(illegal.err, /^Blocked: slice "cli-two" is not in the ledger/);
    assert.equal(cli(['set', 'x', '--state', 'WRONG']).code, 1);
    assert.equal(cli(['set', 'x', '--pr', 'abc', '--state', 'CHECKED']).code, 1);
    assert.equal(cli(['start']).code, 1);
    assert.equal(cli(['explode']).code, 2);
    assert.equal(cli(['list', '--nope']).code, 2);
  });
});
