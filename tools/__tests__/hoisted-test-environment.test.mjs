// A tool hoisted to the root can only import what is resolvable from the root.
// Vitest sits in node_modules/vitest and imports the test environment by name,
// so a lockfile that nests the environment under one workspace breaks every
// test of that workspace with "Cannot find package 'jsdom'". Dependabot built
// exactly that lockfile for jsdom 31 (2026-11-30): all four frontend shards
// failed before running one test (rules/70).
import assert from 'node:assert/strict';
import test from 'node:test';

import { readJson, repoPath } from '../lib/repo.mjs';

const { packages } = readJson(repoPath('package-lock.json'));
const ENVIRONMENTS = ['jsdom', 'happy-dom'];

test('every test environment a workspace declares is resolvable from a root-hoisted vitest', () => {
  if (!packages['node_modules/vitest']) return;
  const unreachable = [];
  for (const [path, entry] of Object.entries(packages)) {
    if (path.includes('node_modules')) continue;
    if (packages[`${path}/node_modules/vitest`]) continue;
    for (const name of ENVIRONMENTS) {
      const declared = entry.devDependencies?.[name] ?? entry.dependencies?.[name];
      if (declared && !packages[`node_modules/${name}`]) {
        unreachable.push(`${path || '(root)'} ${name}@${declared}`);
      }
    }
  }
  assert.deepEqual(unreachable, [], 'hoist the environment to node_modules/ in package-lock.json');
});
