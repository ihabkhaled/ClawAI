import assert from 'node:assert/strict';
import test from 'node:test';
import { versionFile } from '../knowledge/version-impact.mjs';

test('only existing dependency versions qualify, never npm scripts or alias targets', () => {
  const pkg = JSON.stringify({
    name: 'a',
    version: '1.0.0',
    devDependencies: { foo: '^2.2.1', alias: 'npm:foo@1.2.3' },
    scripts: { test: 'node test' },
  });
  const check = (next) => versionFile('package.json', pkg, next);
  assert.ok(check(pkg.replace('2.2.1', '2.2.2')));
  assert.ok(check(pkg.replace('1.0.0', '1.1.0')));
  assert.ok(check(pkg.replace('1.2.3', '7.2.0')));
  for (const [a, b] of [
    ['node test', 'node other'],
    ['npm:foo', 'npm:bar'],
    ['^2.2.1', 'file:other'],
    ['"foo"', '"bar"'],
  ])
    assert.equal(check(pkg.replace(a, b)), false);
});
test('Docker image and Action identity, steps and source cannot piggyback on pin changes', () => {
  const before = 'FROM node:22 AS build\nRUN npm ci';
  assert.ok(versionFile('apps/demo/Dockerfile', before, before.replace('22', '24')));
  assert.equal(versionFile('Dockerfile', before, before.replace('node:22', 'other:24')), false);
  assert.equal(versionFile('Dockerfile', before, before + ' --force'), false);
  const action = '  - uses: actions/checkout@' + 'a'.repeat(40) + ' # v7.0.1';
  const update = action.replace('a'.repeat(40), 'b'.repeat(40)).replace('7.0.1', '7.0.2');
  const path = '.github/workflows/ci.yml';
  assert.ok(versionFile(path, action, update));
  assert.equal(versionFile(path, action, update + '\n  - run: echo other'), false);
  assert.equal(versionFile(path, action, update.replace('actions/', 'other/')), false);
  assert.equal(versionFile('src/module.ts', 'v1', 'v2'), false);
});
