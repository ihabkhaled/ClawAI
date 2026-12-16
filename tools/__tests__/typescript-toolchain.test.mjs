// The TypeScript toolchain (tools/typescript/*): the native compiler is started directly, a
// build is one Node process, and the import rewrite writes what tsc-alias writes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, test } from 'node:test';

import { extractWorkspaces } from '../lib/extractors.mjs';
import { repoPath } from '../lib/repo.mjs';
import { nativeCompilerPath } from '../typescript/native-tsc.mjs';
import { rewriteImports, UnsupportedConfig } from '../typescript/rewrite-imports.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'claw-ts-toolchain-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

const RUN_TS7 = repoPath('tools', 'typescript', 'run-ts7.mjs');
const BUILD = repoPath('tools', 'typescript', 'build.mjs');
const node = (args, options = {}) =>
  spawnSync(process.execPath, args, { encoding: 'utf8', ...options });

// ------------------------------------------------------------------ fixture project
const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'esnext',
    lib: ['ES2022'],
    moduleResolution: 'bundler',
    rootDir: './src',
    outDir: './dist',
    strict: true,
    types: [],
    declaration: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    paths: { '@app/*': ['./src/app/*'], '@lib/*': ['./src/lib/*'] },
  },
  include: ['src/**/*'],
};

const FIXTURE_SOURCES = {
  'src/main.ts': [
    "import { a } from '@app/a';",
    "import { deep } from '@app/deep/thing';",
    "import { folder } from '@lib/folder';",
    "import { util } from './util';",
    "import { sibling } from './dir';",
    "import { up } from './dir/nested';",
    "import data from './data.json';",
    "import type { Shape } from '@app/types';",
    "export * from './util';",
    "export { a as alias } from '@app/a';",
    "export const load = () => import('@app/a');",
    'export const shape: Shape = { n: 1 };',
    'export const all = [a, deep, folder, util, sibling, up, data.k];',
    "// from '@app/a' in a comment is rewritten too, by both tools",
    'export const text = "import x from \'./util\'";',
    "export * as ns from '@app/a';",
    "export const lazyDir = () => import('./dir');",
    'export const multi = [',
    "  import('@app/deep/thing'),",
    '];',
    '',
  ].join('\n'),
  'src/util.ts': 'export const util = 1;\n',
  'src/data.json': '{ "k": 2 }\n',
  'src/dir/index.ts': 'export const sibling = 3;\n',
  'src/dir/nested.ts': "import { util } from '../util';\nexport const up = util;\n",
  'src/app/a.ts': 'export const a = 4;\n',
  'src/app/types.ts': 'export interface Shape { n: number }\n',
  'src/app/deep/thing.ts': "import { a } from '@app/a';\nexport const deep = a;\n",
  'src/lib/folder/index.ts': 'export const folder = 5;\n',
};

function writeFixture(name, { broken = false } = {}) {
  const dir = join(SCRATCH, name);
  rmSync(dir, { recursive: true, force: true });
  for (const [file, text] of Object.entries(FIXTURE_SOURCES)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  if (broken)
    writeFileSync(join(dir, 'src/broken.ts'), "export const n: number = 'not a number';\n");
  writeFileSync(join(dir, 'tsconfig.build.json'), JSON.stringify(TSCONFIG, null, 2));
  return dir;
}

function listFiles(dir, root = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path, root) : [relative(root, path)];
  });
}

// ------------------------------------------------------------------ the native compiler
test('the compiler is the native Go binary, found without going through Node', () => {
  const exe = nativeCompilerPath();
  assert.ok(exe, 'the @typescript/typescript-<os>-<cpu> package is installed for this platform');
  assert.ok(existsSync(exe));
  assert.doesNotMatch(exe, /\.m?js$/u, 'a program, not a script');

  // Executable format by magic number: ELF (Linux), PE "MZ" (Windows), Mach-O (macOS).
  const head = Buffer.alloc(4);
  const fd = openSync(exe, 'r');
  readSync(fd, head, 0, 4, 0);
  const magic = head.toString('hex');
  const known = { linux: '7f454c46', win32: '4d5a', darwin: ['cffaedfe', 'cafebabe', 'feedfacf'] };
  const expected = [known[process.platform]].flat();
  assert.ok(
    expected.some((value) => magic.startsWith(value)),
    `${exe} starts with ${magic}, not a native executable for ${process.platform}`,
  );

  const direct = spawnSync(exe, ['--version'], { encoding: 'utf8' });
  assert.equal(direct.status, 0);
  assert.match(direct.stdout, /^Version 7\./u, 'TypeScript 7, the Go compiler');
  const wrapped = node([RUN_TS7, '--version']);
  assert.equal(wrapped.stdout, direct.stdout, 'run-ts7.mjs runs that same compiler');
  const frontend = node([
    repoPath('apps', 'claw-frontend', 'scripts', 'typecheck-ts7.mjs'),
    '--version',
  ]);
  assert.equal(frontend.stdout, direct.stdout, 'the frontend typecheck runs it too');
});

test('a planted type error fails typecheck, even when the answer is cached', () => {
  const dir = writeFixture('typecheck', { broken: true });
  const args = [
    RUN_TS7,
    '-p',
    join(dir, 'tsconfig.build.json'),
    '--noEmit',
    '--incremental',
    '--tsBuildInfoFile',
    join(dir, 'cache', 'typecheck.tsbuildinfo'),
  ];
  for (const run of ['cold', 'warm']) {
    const result = node(args);
    assert.notEqual(result.status, 0, `${run}: the exit code reports the error`);
    assert.match(result.stdout + result.stderr, /TS2322/u, `${run}: the error is reported`);
  }
  rmSync(join(dir, 'src', 'broken.ts'));
  assert.equal(node(args).status, 0, 'and passes once the error is gone');
});

// ------------------------------------------------------------------ build
test('a build is the compile plus the import rewrite, and a type error stops it', () => {
  const broken = writeFixture('build-broken', { broken: true });
  const failed = node([BUILD, '-p', 'tsconfig.build.json'], { cwd: broken });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout + failed.stderr, /TS2322/u);

  const dir = writeFixture('build-ok');
  const built = node([BUILD, '-p', 'tsconfig.build.json'], { cwd: dir });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const main = readFileSync(join(dir, 'dist/main.js'), 'utf8');
  for (const expected of [
    "from './app/a.js'",
    "from './app/deep/thing.js'",
    "from './lib/folder/index.js'",
    "from './util.js'",
    "from './dir/index.js'",
    "from './dir/nested.js'",
    "from './data.json'",
    "import('./app/a.js')",
  ]) {
    assert.ok(main.includes(expected), `dist/main.js has ${expected}\n${main}`);
  }
  assert.match(readFileSync(join(dir, 'dist/main.d.ts'), 'utf8'), /from '\.\/app\/types\.js'/u);
});

test('the import rewrite writes the same bytes as tsc-alias -f', () => {
  const require = createRequire(import.meta.url);
  const aliasBin = join(
    dirname(require.resolve('tsc-alias/package.json')),
    'dist',
    'bin',
    'index.js',
  );
  const mine = writeFixture('rewrite-mine');
  const reference = join(SCRATCH, 'rewrite-reference');
  rmSync(reference, { recursive: true, force: true });
  // The raw compiler output, once, copied to both folders.
  assert.equal(node([RUN_TS7, '-p', join(mine, 'tsconfig.build.json')]).status, 0);
  cpSync(mine, reference, { recursive: true });

  const changed = rewriteImports(join(mine, 'tsconfig.build.json'));
  assert.ok(changed > 0, 'the compiler output needed rewriting');
  const real = spawnSync(process.execPath, [aliasBin, '-p', 'tsconfig.build.json', '-f'], {
    cwd: reference,
    encoding: 'utf8',
  });
  assert.equal(real.status, 0, real.stdout + real.stderr);

  const files = listFiles(join(mine, 'dist')).sort();
  assert.deepEqual(files, listFiles(join(reference, 'dist')).sort());
  for (const file of files) {
    assert.equal(
      readFileSync(join(mine, 'dist', file), 'utf8'),
      readFileSync(join(reference, 'dist', file), 'utf8'),
      `dist/${file} is byte-identical`,
    );
  }
  assert.equal(
    rewriteImports(join(mine, 'tsconfig.build.json')),
    0,
    'a second run changes nothing',
  );
});

test('a build with a tsconfig the rewrite is not proven for falls back to the real tsc-alias', () => {
  const dir = writeFixture('build-fallback');
  const config = join(dir, 'tsconfig.build.json');
  // A `tsc-alias` section is configuration only tsc-alias itself understands.
  writeFileSync(config, JSON.stringify({ ...TSCONFIG, 'tsc-alias': { verbose: false } }));
  const built = node([BUILD, '-p', 'tsconfig.build.json'], { cwd: dir });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  assert.match(built.stderr, /running tsc-alias instead/u);
  const main = readFileSync(join(dir, 'dist/main.js'), 'utf8');
  assert.ok(main.includes("from './app/a.js'") && main.includes("from './dir/index.js'"), main);
});

test('a tsconfig the rewrite is not proven for is refused, so tsc-alias runs instead', () => {
  const refused = (compilerOptions, extra = {}) => {
    const dir = join(SCRATCH, `unsupported-${Math.random().toString(36).slice(2)}`);
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { ...TSCONFIG.compilerOptions, ...compilerOptions },
        ...extra,
      }),
    );
    return () => rewriteImports(join(dir, 'tsconfig.json'));
  };
  assert.throws(
    refused({ paths: { '@a/*': ['./src/a/*'], '@a/b/*': ['./src/b/*'] } }),
    UnsupportedConfig,
  );
  assert.throws(refused({ moduleResolution: 'node16' }), UnsupportedConfig);
  assert.throws(refused({ paths: { '@a': ['./src/a'] } }), UnsupportedConfig);
  assert.throws(refused({ paths: { '@a/*': ['../shared/*'] } }), UnsupportedConfig);
  assert.throws(refused({}, { references: [{ path: './other' }] }), UnsupportedConfig);
  assert.throws(refused({}, { extends: '../base.json' }), UnsupportedConfig);
  assert.doesNotThrow(refused({}));
});

test('every workspace build goes through build.mjs and no build still needs tsc-alias on its own', () => {
  const offenders = [];
  for (const ws of extractWorkspaces()) {
    if (ws.name === 'claw-frontend') continue;
    const scripts =
      JSON.parse(readFileSync(repoPath(ws.dir, 'package.json'), 'utf8')).scripts ?? {};
    const mustBuildWith =
      /^(npm run prisma:generate && )?node \.\.\/\.\.\/tools\/typescript\/build\.mjs -p tsconfig\.build\.json$/u;
    if (scripts.build !== undefined && !mustBuildWith.test(scripts.build)) {
      offenders.push(`${ws.name} build: ${scripts.build}`);
    }
    for (const [key, value] of Object.entries(scripts)) {
      if (/tsc-alias/u.test(value)) offenders.push(`${ws.name} ${key}: ${value}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('production images copy the whole tools/typescript folder, never single files from it', () => {
  const dockerfiles = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.next')
        continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.startsWith('Dockerfile')) dockerfiles.push(path);
    }
  };
  walk(repoPath('apps'));
  const problems = [];
  for (const file of dockerfiles) {
    const text = readFileSync(file, 'utf8');
    const copiesFile = /^\s*COPY\s+(?:--\S+\s+)*tools\/typescript\/\S+\.mjs/mu.test(text);
    if (copiesFile)
      problems.push(`${relative(repoPath(), file)} copies single files from tools/typescript`);
    const buildsWorkspace = /npm run build/u.test(text);
    const copiesFolder = /^\s*COPY\s+(?:--\S+\s+)*tools\/typescript\/\s/mu.test(text);
    if (buildsWorkspace && !copiesFolder) {
      problems.push(
        `${relative(repoPath(), file)} runs npm run build but never copies tools/typescript/`,
      );
    }
  }
  assert.deepEqual(problems, []);
});
