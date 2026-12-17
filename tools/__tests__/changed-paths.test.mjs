// Changed-file listing and the arguments a change can put on a command line.
// A path git quotes ("\303\251.ts") matches no workspace directory, so its gates were skipped; a
// rename listed only its new path, so the workspace it left was never judged; and a file name went
// straight onto a `vitest related` command line. These tests pin the fixes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import '../lib/test-git-env.mjs';
import {
  changedFiles,
  computeAffectedFromFiles,
  planGate,
  testInvocation,
} from '../affected/index.mjs';
import { dirtyPaths } from '../gates/self-heal.mjs';
import { gitPaths, isUnmappablePath, readBlobs } from '../lib/git.mjs';
import { mentionedEventKeys } from '../lib/manifests.mjs';
import { assertShellSafeArgs, npmInvocation } from '../lib/npm.mjs';

const workspace = (name, dir) => ({
  name,
  dir,
  type: 'nestjs-service',
  scripts: ['lint', 'typecheck', 'test', 'test:related', 'build'],
  internalDeps: [],
});
const WORKSPACES = [workspace('claw-a', 'apps/claw-a'), workspace('claw-b', 'apps/claw-b')];

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** A throwaway repository with one commit, so `git diff --cached` has a base to compare with. */
function scratchRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'claw-changed-paths-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'test@example.invalid']);
  git(dir, ['config', 'user.name', 'test']);
  writeFileSync(join(dir, 'README.md'), 'x\n');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'base']);
  return dir;
}

function write(dir, rel, text = 'export const x = 1;\n') {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

function inRepo(run) {
  const dir = scratchRepo();
  const before = process.cwd();
  process.chdir(dir);
  try {
    return run(dir);
  } finally {
    process.chdir(before);
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a non-ASCII file name is listed unquoted and maps to its workspace', () => {
  inRepo((dir) => {
    const name = 'apps/claw-a/src/\u00e9.ts';
    write(dir, name);
    git(dir, ['add', '.']);
    assert.deepEqual(changedFiles(undefined, { staged: true }), [name]);
    const result = computeAffectedFromFiles(changedFiles(undefined, { staged: true }), WORKSPACES);
    assert.deepEqual(
      result.affected.map((entry) => entry.name),
      ['claw-a'],
    );
    assert.equal(result.unmappable, undefined);
  });
});

test('a file moved out of a workspace still judges the workspace it left', () => {
  inRepo((dir) => {
    write(dir, 'apps/claw-a/src/moved.ts', 'export const moved = 1;\nexport const more = 2;\n');
    git(dir, ['add', '.']);
    git(dir, ['commit', '-q', '-m', 'add']);
    mkdirSync(join(dir, 'apps/claw-b/src'), { recursive: true });
    git(dir, ['mv', 'apps/claw-a/src/moved.ts', 'apps/claw-b/src/moved.ts']);
    const files = changedFiles(undefined, { staged: true });
    assert.deepEqual(files, ['apps/claw-a/src/moved.ts', 'apps/claw-b/src/moved.ts']);
    const names = computeAffectedFromFiles(files, WORKSPACES).affected.map((entry) => entry.name);
    assert.deepEqual(names, ['claw-a', 'claw-b']);
  });
});

test('every changedFiles branch is NUL-safe: a range, and the working tree', () => {
  inRepo((dir) => {
    const name = 'apps/claw-b/src/caf\u00e9 & co.ts';
    write(dir, name);
    git(dir, ['add', '.']);
    git(dir, ['commit', '-q', '-m', 'second']);
    const head = git(dir, ['rev-parse', 'HEAD']).trim();
    const base = git(dir, ['rev-parse', 'HEAD~1']).trim();
    assert.deepEqual(changedFiles(base, { head }), [name]);
    assert.deepEqual(changedFiles(base), [name]);
    // An unstaged edit of a tracked file is part of the working-tree listing.
    write(dir, name, 'export const x = 2;\n');
    assert.deepEqual(changedFiles(base), [name]);
  });
});

test('gitPaths reads names untouched: spaces, quotes, no trimming', () => {
  inRepo((dir) => {
    // Windows cannot store a name with a quote character.
    const names = ['a b/ leading.txt', ...(process.platform === 'win32' ? [] : ['q"uote.txt'])];
    for (const name of names) write(dir, name);
    git(dir, ['add', '.']);
    const paths = gitPaths(['diff', '--cached', '--name-only']);
    assert.deepEqual(paths.sort(), names);
    assert.deepEqual(gitPaths(['ls-files', '--', '*.md']), ['README.md']);
  });
});

test('a path git left quoted widens the scope to every workspace instead of narrowing it', () => {
  assert.equal(isUnmappablePath('"apps/claw-a/src/\\303\\251.ts"'), true);
  assert.equal(isUnmappablePath('apps/claw-a/src/a\nb.ts'), true);
  assert.equal(isUnmappablePath('apps/claw-a/src/\u00e9.ts'), false);
  const result = computeAffectedFromFiles(['"apps/claw-a/src/\\303\\251.ts"'], WORKSPACES);
  assert.equal(result.unmappable, true);
  const { scope } = planGate('typecheck', result, WORKSPACES);
  assert.deepEqual(scope, ['claw-a', 'claw-b']);
});

test('a file name with a shell-special character runs the whole suite, not a related run', () => {
  const entry = (file) => ({ name: 'claw-a', kind: 'direct', files: [file] });
  const ws = WORKSPACES[0];
  for (const bad of [
    'apps/claw-a/src/a&b.test.ts',
    'apps/claw-a/src/a b.ts',
    'apps/claw-a/src/100%.ts',
    'apps/claw-a/src/x;y.ts',
    'apps/claw-a/src/\u00e9.ts',
    "apps/claw-a/src/it's.ts",
  ]) {
    assert.deepEqual(testInvocation(entry(bad), ws), { script: 'test', args: [] }, bad);
  }
});

test('a Next.js [locale]/(portal) path still uses the related run', () => {
  const file = 'apps/claw-a/src/app/[locale]/(portal)/page.tsx';
  const invocation = testInvocation(
    { name: 'claw-a', kind: 'direct', files: [file] },
    WORKSPACES[0],
  );
  assert.deepEqual(invocation, {
    script: 'test:related',
    args: ['src/app/[locale]/(portal)/page.tsx'],
  });
});

test('one unsafe name among safe ones sends the whole workspace to the full suite', () => {
  const files = ['apps/claw-a/src/ok.ts', 'apps/claw-a/src/a&b.ts'];
  assert.equal(
    testInvocation({ name: 'claw-a', kind: 'direct', files }, WORKSPACES[0]).script,
    'test',
  );
});

test('the npm.cmd shell fallback refuses shell-special arguments with a clear error', () => {
  const viaShell = (args) => npmInvocation(args, { cli: null, platform: 'win32' });
  assert.deepEqual(viaShell(['run', 'test', '--', '--maxWorkers=2', 'src/app/[locale]/x.ts']), [
    'npm.cmd',
    ['run', 'test', '--', '--maxWorkers=2', 'src/app/[locale]/x.ts'],
    { shell: true },
  ]);
  for (const bad of ['a&b', 'a|b', 'a>b', '50%', 'src/(portal)/x.ts', 'a b', 'x^y', '"q"', 'a;b']) {
    assert.throws(
      () => viaShell(['run', 'test', '--', bad]),
      /refusing to run npm through a shell/u,
      bad,
    );
  }
  assert.throws(() => assertShellSafeArgs(['\u00e9']), /refusing/u);
});

test('without the shell fallback nothing is refused: npm-cli.js takes the arguments as they are', () => {
  const [command, args, options] = npmInvocation(['run', 'test', '--', 'src/(portal)/a&b.ts'], {
    cli: '/x/npm-cli.js',
  });
  assert.equal(command, process.execPath);
  assert.deepEqual(args, ['/x/npm-cli.js', 'run', 'test', '--', 'src/(portal)/a&b.ts']);
  assert.deepEqual(options, {});
  // POSIX fallback has no shell either.
  assert.deepEqual(npmInvocation(['run', 'x'], { cli: null, platform: 'linux' }), [
    'npm',
    ['run', 'x'],
    { shell: false },
  ]);
});

test('dirtyPaths lists a non-ASCII name unquoted and a rename under both its paths', () => {
  inRepo((dir) => {
    write(dir, 'old name.md', 'one\n');
    git(dir, ['add', '.']);
    git(dir, ['commit', '-q', '-m', 'old']);
    git(dir, ['mv', 'old name.md', 'café.md']);
    write(dir, 'new ü.md');
    assert.deepEqual(dirtyPaths({ cwd: dir }).sort(), ['café.md', 'new ü.md', 'old name.md']);
  });
});

test('readBlobs answers like `git show`: the staged text, null for what is not there', () => {
  inRepo((dir) => {
    write(dir, 'a b.txt', 'staged text\n');
    write(dir, 'café.txt', 'unicode name\n');
    git(dir, ['add', '.']);
    write(dir, 'a b.txt', 'working tree only\n');
    const blobs = readBlobs([':a b.txt', ':café.txt', ':missing.txt', 'HEAD:README.md']);
    assert.equal(blobs.get(':a b.txt'), 'staged text\n');
    assert.equal(blobs.get(':café.txt'), 'unicode name\n');
    assert.equal(blobs.get(':missing.txt'), null);
    assert.equal(blobs.get('HEAD:README.md'), 'x\n');
    for (const ref of blobs.keys()) {
      let shown = null;
      try {
        shown = git(dir, ['show', ref]);
      } catch {
        // `git show` fails for an object that does not exist: the same answer as null.
      }
      assert.equal(blobs.get(ref), shown, ref);
    }
    assert.equal(readBlobs([]).size, 0);
  });
});

test('mentionedEventKeys finds exactly the keys a plain substring search finds', () => {
  const keys = ['FOO', 'FOO_BAR', 'QUX', 'NOPE', 'a-b'];
  for (const text of [
    'EventPattern.FOO_BARBAZ and EventPattern.QUX',
    'EventPattern.EventPattern.QUX',
    'EventPattern.a-b',
    'no pattern here, FOO QUX',
    '',
  ]) {
    const expected = keys.filter((key) => text.includes(`EventPattern.${key}`)).sort();
    assert.deepEqual([...mentionedEventKeys(text, keys)].sort(), expected, text);
  }
});
