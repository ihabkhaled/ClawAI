// Test support for the slice tests: a throwaway git sandbox in os.tmpdir() made
// of a bare "origin", a main checkout cloned from it, and (once a slice is
// started) sibling worktrees in <root>/claw-slices. Real git, no network.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { gitOut } from './git-run.mjs';

// A hook (pre-push) exports these; they would point every sandbox git call at the real repository.
for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) {
  Reflect.deleteProperty(process.env, name);
}

export function createSandbox() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'claw-slice-test-')));
  const origin = join(root, 'origin.git');
  const repo = join(root, 'repo');
  mkdirSync(origin);
  gitOut(['init', '--bare', '--initial-branch=main', origin], { cwd: root });
  mkdirSync(repo);
  gitOut(['init', '--initial-branch=main'], { cwd: repo });
  for (const [key, value] of [
    ['user.name', 'Slice Test'],
    ['user.email', 'slice-test@example.invalid'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false'],
  ]) {
    gitOut(['config', key, value], { cwd: repo });
  }
  gitOut(['remote', 'add', 'origin', origin], { cwd: repo });
  const sandbox = {
    root,
    origin,
    repo,
    worktrees: join(root, 'claw-slices'),
    git: (args, cwd = repo) => gitOut(args, { cwd }),
    /** Write files (path -> content) under `cwd` and commit them. */
    commit(files, message = 'test commit', cwd = repo) {
      for (const [path, content] of Object.entries(files)) {
        const full = join(cwd, path);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, content);
      }
      gitOut(['add', '-A'], { cwd });
      gitOut(['commit', '-m', message], { cwd });
      return gitOut(['rev-parse', 'HEAD'], { cwd });
    },
    /** Write files without committing. */
    write(files, cwd = repo) {
      for (const [path, content] of Object.entries(files)) {
        const full = join(cwd, path);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, content);
      }
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
  sandbox.commit({ 'README.md': 'line one\nline two\nline three\n' }, 'initial');
  sandbox.git(['push', '-u', 'origin', 'main']);
  return sandbox;
}
