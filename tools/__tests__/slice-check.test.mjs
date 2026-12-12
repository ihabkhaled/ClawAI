import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { startSlice } from '../slice/ledger.mjs';
import {
  ADVISORY_FILE_LIMIT,
  changedFiles,
  checkSlice,
  formatCheck,
  mergeConflicts,
  runCli,
} from '../slice/check.mjs';
import { groupOf, isManifest, summarize, underPrefix } from '../slice/lib/workspaces.mjs';
import { createSandbox } from '../slice/lib/test-repo.mjs';

// slice:check refuses a slice that is not landable on its own. Real git in a temp sandbox, no network.

describe('concern grouping', () => {
  test('files group by workspace, top-level directory, root and lockfile', () => {
    assert.equal(groupOf('apps/claw-auth-service/src/a.ts'), 'apps/claw-auth-service');
    assert.equal(groupOf('packages/shared/src/index.ts'), 'packages/shared');
    assert.equal(groupOf('apps/readme.md'), 'apps');
    assert.equal(groupOf('docs/13-adr/adr-1.md'), 'docs');
    assert.equal(groupOf('tools\\slice\\check.mjs'), 'tools');
    assert.equal(groupOf('package.json'), '(root)');
    assert.equal(groupOf('package-lock.json'), 'lockfile');
    assert.deepEqual(summarize(['docs/a.md', 'apps/x/a.ts', 'apps/x/b.ts', 'package-lock.json']), {
      'apps/x': 2,
      docs: 1,
      lockfile: 1,
    });
  });

  test('manifests and prefixes', () => {
    assert.equal(isManifest('package.json'), true);
    assert.equal(isManifest('apps/x/package.json'), true);
    assert.equal(isManifest('apps/x/my-package.json'), false);
    assert.equal(underPrefix('apps/foo/a.ts', 'apps/foo'), true);
    assert.equal(underPrefix('apps/foo/a.ts', 'apps/foo/'), true);
    assert.equal(underPrefix('apps/foobar/a.ts', 'apps/foo'), false);
    assert.equal(underPrefix('docs/a.md', './docs'), true);
    assert.equal(underPrefix('README.md', 'README.md'), true);
  });
});

describe('slice:check', () => {
  let sandbox;
  let work;
  beforeEach(() => {
    sandbox = createSandbox();
    startSlice({ repoRoot: sandbox.repo, name: 'demo', fetch: false });
    work = join(sandbox.worktrees, 'demo');
  });
  afterEach(() => sandbox.cleanup());

  const check = (options = {}) => checkSlice({ cwd: work, ...options });

  test('an unchanged slice has no files and passes with a warning', () => {
    const result = check();
    assert.equal(result.count, 0);
    assert.equal(result.ok, true);
    assert.match(result.warnings[0], /no changed files/);
  });

  test('counts committed, staged, unstaged and untracked files and groups them by concern', () => {
    sandbox.commit({ 'apps/claw-a/src/one.ts': '1', 'docs/a.md': 'a' }, 'committed', work);
    sandbox.write({ 'apps/claw-a/src/two.ts': '2' }, work); // untracked
    sandbox.write({ 'README.md': 'changed\n' }, work); // unstaged edit to a tracked file
    const result = check();
    assert.equal(result.count, 4);
    assert.deepEqual(result.groups, { '(root)': 1, 'apps/claw-a': 2, docs: 1 });
    assert.deepEqual(result.files, [
      'README.md',
      'apps/claw-a/src/one.ts',
      'apps/claw-a/src/two.ts',
      'docs/a.md',
    ]);
    assert.equal(result.ok, true);
    assert.ok(result.warnings.some((w) => /uncommitted/.test(w)));
    assert.match(formatCheck(result), /SLICE CHECK: OK/);
  });

  test('a deleted file counts as a change', () => {
    sandbox.git(['rm', '-q', 'README.md'], work);
    assert.deepEqual(changedFiles({ cwd: work, base: 'origin/main' }), ['README.md']);
  });

  test('paths with spaces survive', () => {
    sandbox.commit({ 'docs/a file with spaces.md': 'x' }, 'spaces', work);
    assert.deepEqual(check().files, ['docs/a file with spaces.md']);
  });

  test('more than 80 files warns but does not refuse; the limit is adjustable', () => {
    const files = Object.fromEntries(
      Array.from({ length: ADVISORY_FILE_LIMIT + 1 }, (_, i) => [`docs/f${i}.md`, `${i}`]),
    );
    sandbox.commit(files, 'many', work);
    const result = check();
    assert.equal(result.count, 81);
    assert.equal(result.ok, true);
    assert.ok(result.warnings.some((w) => /81 files changed \(advisory limit 80\)/.test(w)));
    assert.equal(
      check({ maxFiles: 81 }).warnings.some((w) => /advisory/.test(w)),
      false,
    );
    assert.equal(
      check({ maxFiles: 10 }).warnings.some((w) => /advisory limit 10/.test(w)),
      true,
    );
  });

  test('exactly 80 files is silent', () => {
    const files = Object.fromEntries(
      Array.from({ length: 80 }, (_, i) => [`docs/f${i}.md`, `${i}`]),
    );
    sandbox.commit(files, 'eighty', work);
    assert.equal(
      check().warnings.some((w) => /advisory/.test(w)),
      false,
    );
  });

  test('the lockfile mixed with source files is refused', () => {
    sandbox.commit(
      { 'package-lock.json': '{}', 'apps/claw-a/src/one.ts': '1', 'apps/claw-b/src/two.ts': '2' },
      'mixed',
      work,
    );
    const result = check();
    assert.equal(result.ok, false);
    assert.match(result.refusals[0], /package-lock\.json is mixed with 2 other file\(s\)/);
    assert.match(formatCheck(result), /SLICE CHECK: REFUSED/);
  });

  test('the lockfile alone, or with package.json manifests only, is fine', () => {
    sandbox.commit({ 'package-lock.json': '{}' }, 'lock', work);
    assert.equal(check().ok, true);
    sandbox.commit(
      { 'package.json': '{}', 'apps/claw-a/package.json': '{}', 'packages/x/package.json': '{}' },
      'manifests',
      work,
    );
    assert.equal(check().ok, true);
  });

  test('source files without the lockfile are not subject to the lockfile rule', () => {
    sandbox.commit(
      { 'apps/claw-a/src/one.ts': '1', 'apps/claw-b/src/two.ts': '2' },
      'two workspaces',
      work,
    );
    assert.equal(check().ok, true);
  });

  test('--allow restricts the slice to its concern', () => {
    sandbox.commit(
      { 'apps/foo/a.ts': '1', 'apps/foobar/b.ts': '2', 'docs/c.md': '3' },
      'spread',
      work,
    );
    const result = check({ allow: ['apps/foo', 'docs'] });
    assert.equal(result.ok, false);
    assert.match(
      result.refusals[0],
      /1 file\(s\) outside the allowed concern \(apps\/foo, docs\): apps\/foobar\/b\.ts/,
    );
    assert.equal(check({ allow: ['apps/foo', 'apps/foobar', 'docs/'] }).ok, true);
  });

  test('a branch that would conflict with origin/main is refused, naming the file', () => {
    sandbox.commit({ 'README.md': 'line one\nSLICE\nline three\n' }, 'slice edit', work);
    sandbox.commit({ 'README.md': 'line one\nMAIN\nline three\n' }, 'main edit');
    sandbox.git(['push', 'origin', 'main']);
    sandbox.git(['fetch', 'origin']);
    const result = check();
    assert.equal(result.ok, false);
    assert.match(result.refusals[0], /conflicts in: README\.md/);
    assert.ok(result.warnings.some((w) => /1 commit\(s\) behind origin\/main/.test(w)));
  });

  test('a branch that is behind without conflict only warns', () => {
    sandbox.commit({ 'docs/slice.md': 's' }, 'slice work', work);
    sandbox.commit({ 'other.md': 'main' }, 'main work');
    sandbox.git(['push', 'origin', 'main']);
    sandbox.git(['fetch', 'origin']);
    const result = check();
    assert.equal(result.ok, true);
    assert.ok(result.warnings.some((w) => /behind origin\/main/.test(w)));
    assert.deepEqual(mergeConflicts({ cwd: work, base: 'origin/main' }), {
      conflicts: false,
      files: [],
      checked: true,
    });
  });

  test('--fetch brings in a new origin/main before checking', () => {
    sandbox.commit({ 'README.md': 'line one\nSLICE\nline three\n' }, 'slice edit', work);
    sandbox.commit({ 'README.md': 'line one\nMAIN\nline three\n' }, 'main edit');
    const stale = sandbox.git(['rev-parse', 'origin/main']);
    sandbox.git(['push', 'origin', 'main']);
    sandbox.git(['update-ref', 'refs/remotes/origin/main', stale]); // this clone has not fetched yet
    assert.equal(check().ok, true); // stale origin/main: nothing to see yet
    assert.equal(check({ fetch: true }).ok, false);
  });

  test('a branch that is not slice/<name> is warned about', () => {
    sandbox.git(['switch', '-c', 'feature/x'], work);
    assert.ok(check().warnings.some((w) => /not a slice\/<name> branch/.test(w)));
  });

  test('an unresolvable base is an error, not a pass', () => {
    assert.throws(() => check({ base: 'origin/nope' }), /does not resolve/);
  });
});

describe('slice:check CLI', () => {
  let sandbox;
  let work;
  beforeEach(() => {
    sandbox = createSandbox();
    startSlice({ repoRoot: sandbox.repo, name: 'demo', fetch: false });
    work = join(sandbox.worktrees, 'demo');
  });
  afterEach(() => sandbox.cleanup());

  function cli(args) {
    const out = [];
    const err = [];
    const code = runCli(args, { cwd: work, out: (m) => out.push(m), err: (m) => err.push(m) });
    return { code, out: out.join('\n'), err: err.join('\n') };
  }

  test('exit 0 on a clean slice, with the count and concern summary', () => {
    sandbox.commit({ 'docs/a.md': 'a', 'apps/claw-a/x.ts': 'x' }, 'work', work);
    const result = cli([]);
    assert.equal(result.code, 0);
    assert.match(result.out, /2 file\(s\) changed against origin\/main/);
    assert.match(result.out, /apps\/claw-a: 1/);
    assert.match(result.out, /SLICE CHECK: OK/);
  });

  test('exit 1 on a refusal; --json is parseable', () => {
    sandbox.commit({ 'package-lock.json': '{}', 'apps/claw-a/x.ts': 'x' }, 'mixed', work);
    assert.equal(cli([]).code, 1);
    const json = JSON.parse(cli(['--json']).out);
    assert.equal(json.ok, false);
    assert.equal(json.count, 2);
    assert.equal(cli(['--allow', 'apps/claw-a,package-lock.json']).code, 1);
  });

  test('bad usage exits 2 and a bad base exits 1', () => {
    assert.equal(cli(['--max-files', '0']).code, 2);
    assert.equal(cli(['--bogus']).code, 2);
    const bad = cli(['--base', 'origin/nope']);
    assert.equal(bad.code, 1);
    assert.match(bad.err, /^Blocked: base "origin\/nope" does not resolve/);
  });

  test('--max-files lowers the advisory limit', () => {
    sandbox.commit({ 'docs/a.md': 'a', 'docs/b.md': 'b' }, 'two', work);
    const result = cli(['--max-files', '1']);
    assert.equal(result.code, 0);
    assert.match(result.out, /WARN: 2 files changed \(advisory limit 1\)/);
  });
});
