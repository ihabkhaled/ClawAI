import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { reapTargets } from '../dev/container-reap.mjs';

// Inherited GIT_* variables would point these commands at the real repository.
for (const key of Object.keys(process.env)) {
  if (key.startsWith('GIT_')) Reflect.deleteProperty(process.env, key);
}

const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@local', ...args], {
    stdio: 'ignore',
  });

const LATER = () => Date.now() + 60_000;

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'container-reap-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'src');
  mkdirSync(source);
  git(source, 'init', '-q');
  writeFileSync(path.join(source, '.gitignore'), 'node_modules\n');
  writeFileSync(path.join(source, 'a.txt'), 'a\n');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'a');
  mkdirSync(path.join(root, 'tmp'));
  const clone = (name) => {
    const dir = path.join(root, name);
    execFileSync('git', ['clone', '-q', source, dir], { stdio: 'ignore' });
    mkdirSync(path.join(dir, 'node_modules'));
    return dir;
  };
  return { root, source, clone };
}

const targets = ({ root }, over = {}) =>
  reapTargets({ root, since: LATER(), busy: '', ...over });

test('a copy is never removed, only its rebuildable folders', (t) => {
  const f = fixture(t);
  const clean = f.clone('work-old');
  const nested = f.clone('work-nested');
  const inner = path.join(nested, 'inner');
  mkdirSync(inner);
  git(inner, 'init', '-q');
  writeFileSync(path.join(inner, 'only-here.txt'), 'x\n');
  assert.deepEqual(
    targets(f).sort(),
    [clean, nested].map((dir) => path.join(dir, 'node_modules')).sort(),
  );
});

test('the push checkout is never touched', (t) => {
  const f = fixture(t);
  f.clone('work');
  assert.deepEqual(targets(f), []);
});

test('a copy a process uses, or touched recently, is left alone', (t) => {
  const f = fixture(t);
  const copy = f.clone('work-busy');
  assert.deepEqual(targets(f, { busy: `sh\0${path.join(copy, 'run.sh')}` }), []);
  assert.deepEqual(targets(f, { since: Date.now() - 3_600_000 }), []);
});
