import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { missingImports, packageNameOf, specifiersIn } from '../docker/verify-runtime-imports.mjs';
import { repoPath } from '../lib/repo.mjs';

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'claw-imports-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

test('a bare specifier maps to its package; relative, builtin and URL ones are ignored', () => {
  assert.equal(packageNameOf('zod'), 'zod');
  assert.equal(packageNameOf('@nestjs/common/utils'), '@nestjs/common');
  for (const ignored of ['./a.js', '../b', '/c', '#internal', 'node:fs', 'fs/promises', 'data:x']) {
    assert.equal(packageNameOf(ignored), null, ignored);
  }
});

test('static, re-exported, lazy and required specifiers are all read; comments are not', () => {
  const source = [
    "import { a } from 'static-one';",
    "export * from 'static-two';",
    "} from 'multi-line';",
    "import 'side-effect';",
    "const x = await import('lazy-one');",
    "const y = require('required-one');",
    "// require('commented-out')",
    " * import z from 'in-a-doc-block';",
    "client.import('not-a-module');",
  ].join('\n');
  assert.deepEqual(specifiersIn(source).sort(), [
    'lazy-one',
    'multi-line',
    'required-one',
    'side-effect',
    'static-one',
    'static-two',
  ]);
});

test('a lazy import of a package the production tree lacks fails the check', () => {
  const root = tree({
    'node_modules/present/package.json': '{}',
    'dist/node_modules/nested/package.json': '{}',
    'dist/main.js': "import 'present';\nimport 'nested';\n",
    'dist/lazy.js': "export const load = () => import('dev-only');\n",
  });
  try {
    const { files, missing } = missingImports([join(root, 'dist')]);
    assert.equal(files, 2);
    assert.deepEqual([...missing.keys()], ['dev-only']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the command exits non-zero on a missing package and on an empty directory', () => {
  const script = repoPath('tools/docker/verify-runtime-imports.mjs');
  const broken = tree({ 'dist/main.js': "require('definitely-not-installed-pkg');\n" });
  const empty = tree({ 'dist/readme.txt': '' });
  try {
    for (const root of [broken, empty]) {
      assert.throws(() =>
        execFileSync(process.execPath, [script, join(root, 'dist')], { stdio: 'pipe' }),
      );
    }
  } finally {
    rmSync(broken, { recursive: true, force: true });
    rmSync(empty, { recursive: true, force: true });
  }
});
