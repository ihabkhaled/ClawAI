import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// The script finds `.next` from its own location, so the test runs a copy inside a throwaway workspace.
function inThrowawayWorkspace(prepare, check) {
  const root = mkdtempSync(join(tmpdir(), 'clear-build-output-'));
  try {
    mkdirSync(join(root, 'scripts'));
    cpSync(
      repoPath('apps', 'claw-frontend', 'scripts', 'clear-build-output.mjs'),
      join(root, 'scripts', 'clear-build-output.mjs'),
    );
    prepare(root);
    const result = spawnSync(process.execPath, [join('scripts', 'clear-build-output.mjs')], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    check(join(root, '.next'));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

test('a production build keeps .next/cache and removes the rest of the build output', () => {
  inThrowawayWorkspace(
    (root) => {
      mkdirSync(join(root, '.next', 'cache', 'webpack'), { recursive: true });
      mkdirSync(join(root, '.next', 'server'), { recursive: true });
      writeFileSync(join(root, '.next', 'cache', 'webpack', 'pack'), 'kept');
      writeFileSync(join(root, '.next', 'server', 'page.js'), 'stale');
      writeFileSync(join(root, '.next', 'BUILD_ID'), 'stale');
    },
    (next) => {
      assert.equal(existsSync(join(next, 'cache', 'webpack', 'pack')), true);
      assert.equal(existsSync(join(next, 'server')), false);
      assert.equal(existsSync(join(next, 'BUILD_ID')), false);
    },
  );
});

test('a production build that starts without .next succeeds', () => {
  inThrowawayWorkspace(
    () => {},
    (next) => assert.equal(existsSync(next), false),
  );
});
