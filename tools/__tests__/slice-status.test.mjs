import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { setSlice, startSlice } from '../slice/ledger.mjs';
import { failedChecks, listSlicePrs } from '../slice/lib/gh.mjs';
import { ledgerPathFor, updateLedger } from '../slice/lib/ledger-store.mjs';
import { createSandbox } from '../slice/lib/test-repo.mjs';
import { STUCK_AFTER_MS, formatReport, reconcile, runCli } from '../slice/status.mjs';

// slice:status is the batch's honesty check: it must exit 1 for every kind of disagreement between
// the ledger, git worktrees/branches and GitHub. Real git in a temp sandbox; gh is always a fake.

const T0 = Date.parse('2026-12-12T10:00:00.000Z');
const HOUR = 3_600_000;

/** A fake gh. prs: rows as gh prints them; checks: { [number]: rows | 'none' } for `pr checks --required`. */
function fakeGh({ prs = [], checks = {}, unavailable = false, fail = false } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args.join(' '));
    if (unavailable)
      return { status: null, stdout: '', stderr: 'spawn gh ENOENT', unavailable: true };
    if (fail) return { status: 1, stdout: '', stderr: 'HTTP 401: bad credentials' };
    if (args[0] === 'pr' && args[1] === 'list')
      return { status: 0, stdout: JSON.stringify(prs), stderr: '' };
    if (args[0] === 'pr' && args[1] === 'checks') {
      const rows = checks[args[2]];
      if (rows === undefined || rows === 'none') {
        return { status: 1, stdout: '', stderr: 'no required checks reported' };
      }
      return { status: 1, stdout: JSON.stringify(rows), stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'unexpected gh call' };
  };
  gh.calls = calls;
  return gh;
}

function pr(number, name, state = 'OPEN', extra = {}) {
  return {
    number,
    headRefName: `slice/${name}`,
    state,
    isDraft: false,
    url: `https://example.invalid/pull/${number}`,
    statusCheckRollup: [],
    ...extra,
  };
}

describe('slice:status reconciler', () => {
  let sandbox;
  let repo;
  beforeEach(() => {
    sandbox = createSandbox();
    repo = sandbox.repo;
  });
  afterEach(() => sandbox.cleanup());

  const start = (name, extra = {}) =>
    startSlice({ repoRoot: repo, name, fetch: false, now: () => T0, ...extra });
  const force = (name, patch) =>
    updateLedger(ledgerPathFor(repo), (ledger) => {
      Object.assign(ledger.slices[name], patch);
    });
  const status = (options = {}) =>
    reconcile({ repoRoot: repo, now: () => T0 + 60_000, gh: fakeGh(), ...options });
  const codes = (report) => report.findings.map((f) => f.code).sort();

  test('an empty ledger is ALL MERGED and exits 0', () => {
    const report = status();
    assert.equal(report.verdict, 'SLICES: ALL MERGED');
    assert.equal(report.exitCode, 0);
    assert.deepEqual(report.findings, []);
  });

  test('a live slice is OPEN and exits 1 with its name in the verdict', () => {
    start('alpha');
    start('beta');
    const report = status();
    assert.equal(report.exitCode, 1);
    assert.equal(report.verdict, 'SLICES: 2 OPEN (alpha, beta)');
    assert.deepEqual(codes(report), []);
    assert.equal(report.slices[0].ahead, 0);
    assert.equal(report.slices[0].worktree, true);
  });

  test('MERGED and ABANDONED slices (worktree gone) exit 0', () => {
    start('alpha');
    start('beta');
    force('alpha', { state: 'MERGED' });
    force('beta', { state: 'ABANDONED' });
    sandbox.git(['worktree', 'remove', '--force', join(sandbox.worktrees, 'alpha')]);
    sandbox.git(['branch', '-D', 'slice/alpha']);
    const report = status();
    assert.equal(report.exitCode, 0);
    assert.equal(report.verdict, 'SLICES: ALL MERGED');
  });

  test('PARKED with a reason exits 0 and is reported, however old it is', () => {
    start('alpha');
    setSlice({
      repoRoot: repo,
      name: 'alpha',
      state: 'PARKED',
      reason: 'waiting for the schema owner',
    });
    const report = status({ now: () => T0 + 10 * HOUR });
    assert.equal(report.exitCode, 0);
    assert.equal(report.verdict, 'SLICES: ALL MERGED (1 PARKED: alpha)');
    assert.deepEqual(report.parked, ['alpha']);
  });

  test('orphan worktree and branch (no ledger entry) are reported', () => {
    sandbox.git([
      'worktree',
      'add',
      '-b',
      'slice/ghost',
      join(sandbox.worktrees, 'ghost'),
      'origin/main',
    ]);
    const report = status();
    assert.deepEqual(codes(report), ['ORPHAN_BRANCH', 'ORPHAN_WORKTREE']);
    assert.equal(report.exitCode, 1);
    assert.match(report.verdict, /^SLICES: 2 OPEN \(orphan:/);
  });

  test('an orphan local branch alone is reported', () => {
    sandbox.git(['branch', 'slice/lonely']);
    const report = status();
    assert.deepEqual(codes(report), ['ORPHAN_BRANCH']);
    assert.equal(report.findings[0].subject, 'slice/lonely');
  });

  test('a worktree under claw-slices on a non-slice branch is an orphan too', () => {
    sandbox.git([
      'worktree',
      'add',
      '-b',
      'scratch',
      join(sandbox.worktrees, 'scratch'),
      'origin/main',
    ]);
    assert.deepEqual(codes(status()), ['ORPHAN_WORKTREE']);
  });

  test('an orphan remote branch is reported unless a finished PR owns it', () => {
    sandbox.git(['push', 'origin', 'main:refs/heads/slice/remote-only']);
    const report = status();
    assert.deepEqual(codes(report), ['ORPHAN_REMOTE_BRANCH']);
    assert.equal(report.findings[0].subject, 'origin/slice/remote-only');
    const merged = status({ gh: fakeGh({ prs: [pr(7, 'remote-only', 'MERGED')] }) });
    assert.deepEqual(codes(merged), []);
    assert.equal(merged.exitCode, 0);
  });

  test('an open labelled PR without an entry is an orphan PR; a merged one is not', () => {
    const open = status({ gh: fakeGh({ prs: [pr(9, 'nobody')], checks: { 9: [] } }) });
    assert.deepEqual(codes(open), ['ORPHAN_PR']);
    const merged = status({ gh: fakeGh({ prs: [pr(9, 'nobody', 'MERGED')] }) });
    assert.deepEqual(codes(merged), []);
  });

  test('a ledger entry with no worktree or no branch is reported', () => {
    start('alpha');
    start('beta');
    sandbox.git(['worktree', 'remove', '--force', join(sandbox.worktrees, 'alpha')]);
    sandbox.git(['worktree', 'remove', '--force', join(sandbox.worktrees, 'beta')]);
    sandbox.git(['branch', '-D', 'slice/beta']);
    const report = status();
    assert.deepEqual(codes(report), ['MISSING_BRANCH', 'MISSING_WORKTREE', 'MISSING_WORKTREE']);
    assert.equal(report.exitCode, 1);
  });

  test('a worktree directory deleted by hand (prunable) counts as missing', () => {
    start('alpha');
    rmSync(join(sandbox.worktrees, 'alpha'), { recursive: true, force: true });
    const report = status();
    assert.deepEqual(codes(report), ['MISSING_WORKTREE']);
    assert.equal(report.exitCode, 1);
  });

  test('a branch that exists only on the remote satisfies MISSING_BRANCH', () => {
    start('alpha');
    sandbox.git(['push', 'origin', 'slice/alpha']);
    sandbox.git(['worktree', 'remove', '--force', join(sandbox.worktrees, 'alpha')]);
    sandbox.git(['branch', '-D', 'slice/alpha']);
    assert.deepEqual(codes(status()), ['MISSING_WORKTREE']);
  });

  test('stuck detection uses the injected clock and the 2 hour limit', () => {
    start('alpha');
    assert.deepEqual(codes(status({ now: () => T0 + 2 * HOUR })), []);
    const late = status({ now: () => T0 + 2 * HOUR + 1 });
    assert.deepEqual(codes(late), ['STUCK']);
    assert.match(late.findings[0].message, /alpha has been STARTED for 2h00m/);
    assert.equal(STUCK_AFTER_MS, 2 * HOUR);
    assert.deepEqual(codes(status({ now: () => T0 + 3 * HOUR, stuckMs: 4 * HOUR })), []);
  });

  test('PARKED and finished slices are never stuck; PR_OPEN and CHECKED are', () => {
    start('parked');
    start('checked');
    start('prs');
    setSlice({ repoRoot: repo, name: 'parked', state: 'PARKED', reason: 'blocked', now: () => T0 });
    setSlice({ repoRoot: repo, name: 'checked', state: 'CHECKED', now: () => T0 });
    setSlice({ repoRoot: repo, name: 'prs', state: 'CHECKED', now: () => T0 });
    setSlice({ repoRoot: repo, name: 'prs', state: 'LANDED_BRANCH', now: () => T0 });
    setSlice({ repoRoot: repo, name: 'prs', state: 'PR_OPEN', prNumber: 5, now: () => T0 });
    const report = status({
      now: () => T0 + 5 * HOUR,
      gh: fakeGh({ prs: [pr(5, 'prs')], checks: { 5: [] } }),
    });
    assert.deepEqual(
      report.findings
        .filter((f) => f.code === 'STUCK')
        .map((f) => f.subject)
        .sort(),
      ['checked', 'prs'],
    );
  });

  test('failed required checks on an open PR are reported; passing ones are not', () => {
    start('alpha');
    const at = { now: () => T0 };
    setSlice({ repoRoot: repo, name: 'alpha', state: 'CHECKED', ...at });
    setSlice({ repoRoot: repo, name: 'alpha', state: 'LANDED_BRANCH', ...at });
    setSlice({ repoRoot: repo, name: 'alpha', state: 'PR_OPEN', prNumber: 12, ...at });
    const failing = status({
      gh: fakeGh({
        prs: [pr(12, 'alpha')],
        checks: {
          12: [
            { name: 'qa-evidence', bucket: 'fail', state: 'FAILURE' },
            { name: 'lint', bucket: 'pass', state: 'SUCCESS' },
          ],
        },
      }),
    });
    assert.deepEqual(codes(failing), ['PR_CHECKS_FAILED']);
    assert.match(failing.findings[0].message, /required checks: qa-evidence$/);
    const passing = status({
      gh: fakeGh({
        prs: [pr(12, 'alpha')],
        checks: { 12: [{ name: 'lint', bucket: 'pass', state: 'SUCCESS' }] },
      }),
    });
    assert.deepEqual(codes(passing), []);
    assert.equal(passing.exitCode, 1); // still OPEN, just not failing
  });

  test('without a required-check answer the status rollup is used and labelled', () => {
    start('alpha');
    const rollup = [
      { name: 'build', conclusion: 'FAILURE' },
      { context: 'ci/legacy', state: 'ERROR' },
      { name: 'ok', conclusion: 'SUCCESS' },
    ];
    const report = status({
      gh: fakeGh({ prs: [pr(3, 'alpha', 'OPEN', { statusCheckRollup: rollup })] }),
    });
    const finding = report.findings.find((f) => f.code === 'PR_CHECKS_FAILED');
    assert.match(finding.message, /checks \(required status unknown\): build, ci\/legacy/);
  });

  test('ledger and GitHub disagreements are reported', () => {
    start('merged-on-gh');
    start('closed-on-gh');
    start('merged-in-ledger');
    start('lost-pr');
    force('merged-on-gh', { state: 'PR_OPEN', prNumber: 1 });
    force('closed-on-gh', { state: 'PR_OPEN', prNumber: 2 });
    force('merged-in-ledger', { state: 'MERGED' });
    force('lost-pr', { state: 'PR_OPEN', prNumber: 4 });
    const report = status({
      gh: fakeGh({
        prs: [
          pr(1, 'merged-on-gh', 'MERGED'),
          pr(2, 'closed-on-gh', 'CLOSED'),
          pr(3, 'merged-in-ledger', 'OPEN'),
        ],
        checks: { 3: [] },
      }),
    });
    const by = Object.fromEntries(report.findings.map((f) => [f.subject, f.code]));
    assert.equal(by['merged-on-gh'], 'PR_MERGED_NOT_RECORDED');
    assert.equal(by['closed-on-gh'], 'PR_CLOSED_NOT_RECORDED');
    assert.equal(by['merged-in-ledger'], 'LEDGER_MERGED_PR_NOT');
    assert.equal(by['lost-pr'], 'PR_NOT_FOUND');
  });

  test('a recorded PR number that differs from the open PR is reported', () => {
    start('alpha');
    force('alpha', { state: 'PR_OPEN', prNumber: 10 });
    const report = status({ gh: fakeGh({ prs: [pr(11, 'alpha')], checks: { 11: [] } }) });
    assert.ok(codes(report).includes('PR_NUMBER_MISMATCH'));
  });

  test('a MERGED entry whose branch has unmerged commits needs a merged PR to be believed', () => {
    start('alpha');
    sandbox.commit({ 'a.txt': 'a\n' }, 'slice work', join(sandbox.worktrees, 'alpha'));
    force('alpha', { state: 'MERGED' });
    assert.deepEqual(codes(status({ gh: fakeGh({ unavailable: true }) })), ['UNVERIFIED_MERGE']);
    assert.deepEqual(codes(status({ gh: fakeGh({ prs: [pr(8, 'alpha', 'MERGED')] }) })), []);
  });

  test('gh unavailable or failing degrades to a git-only report and says so', () => {
    start('alpha');
    for (const gh of [fakeGh({ unavailable: true }), fakeGh({ fail: true }), null]) {
      const report = status({ gh });
      assert.equal(report.ghAvailable, false);
      assert.ok(
        report.notes.some((n) => /GitHub not checked, git-only report/.test(n)),
        report.notes.join('|'),
      );
      assert.equal(report.slices.length, 1);
      assert.equal(report.exitCode, 1);
    }
    assert.match(status({ gh: fakeGh({ fail: true }) }).notes.join('|'), /bad credentials/);
  });

  test('an unreachable remote is reported as a note, not a crash', () => {
    start('alpha');
    sandbox.git(['remote', 'set-url', 'origin', join(sandbox.root, 'missing.git')]);
    const report = status();
    assert.equal(report.remoteAvailable, false);
    assert.ok(report.notes.some((n) => /remote branches not checked/.test(n)));
    assert.equal(status({ checkRemote: false }).remoteAvailable, false);
  });

  test('ahead counts commits not in origin/main', () => {
    start('alpha');
    sandbox.commit({ 'a.txt': 'a\n' }, 'one', join(sandbox.worktrees, 'alpha'));
    sandbox.commit({ 'b.txt': 'b\n' }, 'two', join(sandbox.worktrees, 'alpha'));
    assert.equal(status().slices[0].ahead, 2);
  });

  test('a damaged ledger is an error, never an empty report', () => {
    const path = ledgerPathFor(repo);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '{ broken');
    assert.throws(() => status(), /not valid JSON/);
  });
});

describe('gh helpers', () => {
  test('listSlicePrs maps rows and reports a failure reason', () => {
    const ok = listSlicePrs(fakeGh({ prs: [pr(1, 'a')] }));
    assert.equal(ok.available, true);
    assert.deepEqual([ok.prs[0].number, ok.prs[0].branch, ok.prs[0].state], [1, 'slice/a', 'OPEN']);
    const broken = listSlicePrs(() => ({ status: 0, stdout: 'not json', stderr: '' }));
    assert.equal(broken.available, false);
    assert.match(broken.reason, /unreadable/);
  });

  test('failedChecks treats cancelled required checks as failed', () => {
    const gh = fakeGh({
      checks: {
        1: [
          { name: 'a', bucket: 'cancel' },
          { name: 'b', bucket: 'pending' },
        ],
      },
    });
    assert.deepEqual(failedChecks(gh, { number: 1, rollup: [] }), { names: ['a'], required: true });
  });
});

describe('slice:status CLI', () => {
  let sandbox;
  beforeEach(() => {
    sandbox = createSandbox();
  });
  afterEach(() => sandbox.cleanup());

  function cli(args, deps = {}) {
    const out = [];
    const err = [];
    const code = runCli(args, {
      cwd: sandbox.repo,
      gh: fakeGh(),
      out: (m) => out.push(m),
      err: (m) => err.push(m),
      ...deps,
    });
    return { code, out: out.join('\n'), err: err.join('\n') };
  }

  test('exit 0 and one verdict line when nothing is open; --json is parseable', () => {
    const text = cli([]);
    assert.equal(text.code, 0);
    assert.equal(text.out.split('\n').at(-1), 'SLICES: ALL MERGED');
    const json = JSON.parse(cli(['--json']).out);
    assert.equal(json.exitCode, 0);
    assert.equal(json.verdict, 'SLICES: ALL MERGED');
  });

  test('exit 1 with problems listed before the verdict while a slice is open', () => {
    startSlice({ repoRoot: sandbox.repo, name: 'alpha', fetch: false });
    sandbox.git(['branch', 'slice/lonely']);
    const result = cli([]);
    assert.equal(result.code, 1);
    const lines = result.out.split('\n');
    assert.match(lines.at(-1), /^SLICES: 2 OPEN \(alpha, orphan:slice\/lonely\)$/);
    assert.ok(lines.some((l) => l.startsWith('PROBLEM ORPHAN_BRANCH')));
    assert.ok(lines.some((l) => /^ {2}alpha {2}STARTED/.test(l)));
    assert.equal(JSON.parse(cli(['--json']).out).exitCode, 1);
  });

  test('--no-gh and --stuck-hours are honoured; bad usage exits 2', () => {
    startSlice({ repoRoot: sandbox.repo, name: 'alpha', fetch: false });
    const gh = fakeGh();
    cli(['--no-gh'], { gh });
    assert.deepEqual(gh.calls, []);
    assert.equal(cli(['--stuck-hours', '0']).code, 2);
    assert.equal(cli(['--bogus']).code, 2);
    const stuck = cli(['--stuck-hours', '0.0001', '--no-remote'], { now: () => Date.now() + HOUR });
    assert.match(stuck.out, /PROBLEM STUCK/);
  });

  test('an unreadable ledger exits 1 with Blocked', () => {
    const path = ledgerPathFor(sandbox.repo);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '{ broken');
    const result = cli([]);
    assert.equal(result.code, 1);
    assert.match(result.err, /^Blocked: ledger .* is not valid JSON/);
  });

  test('formatReport ends with the verdict', () => {
    const report = { notes: ['n'], slices: [], findings: [], verdict: 'SLICES: ALL MERGED' };
    assert.equal(formatReport(report).split('\n').at(-1), 'SLICES: ALL MERGED');
  });
});
