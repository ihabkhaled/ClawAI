import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  duplicateBuilds,
  idleDependencyFolders,
  oldEditorBuilds,
  staleSwapFiles,
} from '../dev/disk-cleanup.mjs';

const OLD = new Date(Date.now() - 24 * 3_600_000);
const SINCE = Date.now() - 3 * 3_600_000;

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'disk-cleanup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(root, relative, { old = true, body = 'x' } = {}) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
  if (old) {
    for (let dir = file; dir !== root; dir = path.dirname(dir)) utimesSync(dir, OLD, OLD);
  }
  return file;
}

test('only dependencies of an idle copy are offered', (t) => {
  const root = fixture(t);
  write(root, 'busy/src/a.ts', { old: false });
  write(root, 'busy/node_modules/p/i.js');
  write(root, 'idle/src/a.ts');
  write(root, 'idle/node_modules/p/i.js');
  assert.deepEqual(idleDependencyFolders(root, SINCE), [path.join(root, 'idle', 'node_modules')]);
});

test('a junction is never followed', (t) => {
  const root = fixture(t);
  const outside = fixture(t);
  write(outside, 'node_modules/keep.js');
  mkdirSync(path.join(root, 'copy'));
  symlinkSync(outside, path.join(root, 'copy', 'linked'), 'junction');
  assert.deepEqual(idleDependencyFolders(root, SINCE), []);
  assert.equal(existsSync(path.join(outside, 'node_modules', 'keep.js')), true);
});

test('a build copy is offered only when identical to the original', (t) => {
  const root = fixture(t);
  const originals = fixture(t);
  write(originals, 'a.vsix', { body: 'same' });
  write(originals, 'b.vsix', { body: 'real' });
  const same = write(root, 'copy/builds/a.vsix', { body: 'same' });
  write(root, 'copy/builds/b.vsix', { body: 'edited' });
  write(root, 'copy/builds/only-here.vsix');
  write(root, 'busy/src/a.ts', { old: false });
  write(root, 'busy/builds/a.vsix', { body: 'same' });
  assert.deepEqual(duplicateBuilds(root, originals, SINCE), [same]);
});

test('the oldest and newest editor builds stay', (t) => {
  const root = fixture(t);
  for (const v of ['1.106.0', '1.130.0', '1.148.0', '1.99.0']) {
    mkdirSync(path.join(root, `vscode-win32-x64-archive-${v}`));
  }
  assert.deepEqual(
    oldEditorBuilds(root).map((p) => path.basename(p)),
    ['vscode-win32-x64-archive-1.106.0', 'vscode-win32-x64-archive-1.130.0'],
  );
});

test('a swap file from this boot stays', (t) => {
  const root = fixture(t);
  const stale = write(root, 'one/swap.vhdx');
  write(root, 'two/swap.vhdx', { old: false });
  assert.deepEqual(staleSwapFiles(root, SINCE), [stale]);
});

test('removing dependencies leaves a linked folder alone', (t) => {
  const root = fixture(t);
  const outside = fixture(t);
  write(outside, 'keep.js');
  write(root, 'node_modules/p/i.js');
  symlinkSync(outside, path.join(root, 'node_modules', 'linked'), 'junction');
  rmSync(path.join(root, 'node_modules'), { recursive: true, force: true });
  assert.equal(existsSync(path.join(outside, 'keep.js')), true);
});
