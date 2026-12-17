// A hook exports GIT_DIR. Nothing a gate starts may act on the real repository because of it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import '../lib/test-git-env.mjs';
import { dropHookGitEnv, HOOK_GIT_ENV } from '../lib/hook-git-env.mjs';

const TESTS = dirname(fileURLToPath(import.meta.url));
const ROOT = join(TESTS, '..', '..');
const CREATES_REPO = /['"]init['"]|git init\b|git clone\b/u;
const ISOLATED = /lib\/test-git-env\.mjs|slice\/lib\/test-repo\.mjs/u;

test('dropHookGitEnv removes what a hook exports and nothing else', () => {
  const env = { PATH: 'p', GIT_AUTHOR_NAME: 'kept' };
  for (const name of HOOK_GIT_ENV) env[name] = 'x';
  assert.deepEqual(dropHookGitEnv(env), { PATH: 'p', GIT_AUTHOR_NAME: 'kept' });
});

test('every tooling test that creates a repository drops the hook environment first', () => {
  const unsafe = readdirSync(TESTS)
    .filter((name) => name.endsWith('.test.mjs'))
    .filter((name) => {
      const text = readFileSync(join(TESTS, name), 'utf8');
      return CREATES_REPO.test(text) && /execFile|spawn/u.test(text) && !ISOLATED.test(text);
    });
  assert.deepEqual(unsafe, [], `import '../lib/test-git-env.mjs' first in: ${unsafe.join(', ')}`);
});

test('the pre-push runner drops the hook environment before it starts any gate', () => {
  const source = readFileSync(join(ROOT, 'tools', 'gates', 'pre-push.mjs'), 'utf8');
  const main = source.slice(source.indexOf('if (isMain(import.meta.url))'));
  assert.ok(main.indexOf('dropHookGitEnv()') > 0);
  assert.ok(main.indexOf('dropHookGitEnv()') < main.indexOf('prePush('));
});

test('a fixture test started with GIT_DIR set leaves that repository alone', () => {
  const decoy = mkdtempSync(join(tmpdir(), 'hook-git-env-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: decoy, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    git(
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'one',
    );
    const before = [readFileSync(join(decoy, '.git', 'config'), 'utf8'), git('for-each-ref')];
    const child = spawnSync(
      process.execPath,
      ['--test', join(TESTS, 'tunables-ratchet.test.mjs')],
      {
        cwd: ROOT,
        encoding: 'utf8',
        // node:test marks its children; without clearing it the nested run reports nothing.
        env: { ...process.env, NODE_TEST_CONTEXT: undefined, GIT_DIR: join(decoy, '.git') },
      },
    );
    assert.equal(child.status, 0, child.stdout.slice(-2000));
    assert.deepEqual(
      [readFileSync(join(decoy, '.git', 'config'), 'utf8'), git('for-each-ref')],
      before,
    );
  } finally {
    rmSync(decoy, { recursive: true, force: true });
  }
});
