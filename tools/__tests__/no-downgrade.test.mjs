// Dependencies only move up (rules/70): a manifest spec, an action pin or a
// directly locked version that goes down fails the commit, the push and CI.
// The git-backed cases use a throwaway repository in the temp directory, so
// this suite never touches the real one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import '../lib/test-git-env.mjs';
import {
  actionDowngrades,
  applyWaivers,
  checkRange,
  compareVersions,
  directLockDowngrades,
  downgradeProblem,
  lockBelowSpec,
  lockDowngrades,
  manifestDowngrades,
  specFloors,
} from '../deps/no-downgrade.mjs';
import { repoPath } from '../lib/repo.mjs';

const manifest = (sections) => ({ 'apps/a/package.json': sections });
const names = (findings) => findings.map((finding) => finding.name);

test('versions compare numerically, and a prerelease sorts before its release', () => {
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0);
  assert.ok(compareVersions('5.0.202611250539', '5.0.202611210415') > 0);
  assert.ok(compareVersions('2.0.0-rc.1', '2.0.0') < 0);
  assert.ok(compareVersions('2.0.0-rc.10', '2.0.0-rc.9') > 0);
  assert.equal(compareVersions('2.0', '2.0.0'), 0);
});

test('a spec is read as the lowest version of its lowest and highest alternative', () => {
  assert.deepEqual(specFloors('^1.2.3'), { low: '1.2.3', high: '1.2.3' });
  assert.deepEqual(specFloors('>=10 <11'), { low: '10', high: '10' });
  assert.deepEqual(specFloors('^22.23.4 || >=26.12.1'), { low: '22.23.4', high: '26.12.1' });
  assert.deepEqual(specFloors('npm:typescript@7.0.2'), { low: '7.0.2', high: '7.0.2' });
  assert.equal(specFloors('*'), null);
  assert.equal(specFloors('$eslint'), null);
});

test('a lower direct spec fails; a raise, a removal and a new package pass', () => {
  const base = manifest({
    devDependencies: { '@playwright/test': '^1.65.1', gone: '^3.0.0', vitest: '5.1.1' },
  });
  const head = manifest({
    devDependencies: { '@playwright/test': '^1.64.1', vitest: '5.1.2', added: '^0.1.0' },
  });
  const findings = manifestDowngrades(base, head);
  assert.deepEqual(names(findings), ['@playwright/test']);
  assert.equal(findings[0].from, '^1.65.1');
  assert.equal(findings[0].to, '^1.64.1');
  assert.match(findings[0].where, /apps\/a\/package\.json devDependencies/u);
});

test('moving a package between sections cannot hide a downgrade', () => {
  const findings = manifestDowngrades(
    manifest({ dependencies: { tar: '^7.5.24' } }),
    manifest({ devDependencies: { tar: '^7.5.23' } }),
  );
  assert.deepEqual(names(findings), ['tar']);
});

test('peer ranges, nested overrides and unversioned replacements are judged too', () => {
  const base = manifest({
    peerDependencies: { react: '^19.0.0' },
    overrides: { next: { sharp: '^0.35.3' }, multer: '^2.5.0' },
    dependencies: { axios: '^1.21.1' },
  });
  const head = manifest({
    peerDependencies: { react: '^18.0.0 || ^19.0.0' },
    overrides: { next: { sharp: '^0.34.0' }, multer: '^2.5.0' },
    dependencies: { axios: '*' },
  });
  assert.deepEqual(names(manifestDowngrades(base, head)).sort(), ['axios', 'next>sharp', 'react']);
});

test('an override that points at a direct dependency is judged by the spec it names', () => {
  const base = manifest({ dependencies: { odm: '^9.12.3' }, overrides: { odm: '^9.12.3' } });
  const raised = manifest({ dependencies: { odm: '^9.13.1' }, overrides: { odm: '$odm' } });
  assert.deepEqual(manifestDowngrades(base, raised), []);
  const lowered = manifest({ dependencies: { odm: '^9.12.0' }, overrides: { odm: '$odm' } });
  assert.deepEqual(names(manifestDowngrades(base, lowered)), ['odm', 'odm']);
  const dangling = manifest({ dependencies: {}, overrides: { odm: '$odm' } });
  assert.deepEqual(names(manifestDowngrades(base, dangling)), ['odm']);
});

test('no root override repeats a direct dependency with a spec of its own', () => {
  // npm refuses the next upgrade with EOVERRIDE: Dependabot raised the direct
  // `mongoose` spec, the literal override stayed behind, and its whole grouped
  // job failed (run 46406340027, 2026-11-30). `$name` follows the direct spec.
  const root = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
  const direct = { ...root.dependencies, ...root.devDependencies };
  // An object only overrides what the package depends on, unless it has a "." of its own.
  const ownSpec = (spec) => (typeof spec === 'object' ? spec['.'] : spec);
  const repeated = Object.entries(root.overrides ?? {})
    .filter(([name, spec]) => name in direct && ![undefined, `$${name}`].includes(ownSpec(spec)))
    .map(([name]) => name);
  assert.deepEqual(repeated, [], 'write these overrides as "$<name>"');
});

test('internal @claw packages are release-managed, not dependencies', () => {
  assert.deepEqual(
    manifestDowngrades(
      manifest({ dependencies: { '@claw/shared-types': '1.260.2' } }),
      manifest({ dependencies: { '@claw/shared-types': '*' } }),
    ),
    [],
  );
});

const pin = (sha, version, action = 'github/codeql-action/init') =>
  `      - uses: ${action}@${sha.repeat(40)}${version ? ` # ${version}` : ''}\n`;

test('an action pin that goes down fails, in one file or in a new one', () => {
  const base = { '.github/workflows/ci.yml': pin('a', 'v4.39.4') };
  const lowered = actionDowngrades(base, { '.github/workflows/ci.yml': pin('b', 'v4.39.3') });
  assert.deepEqual(names(lowered), ['github/codeql-action']);

  const added = actionDowngrades(base, {
    ...base,
    '.github/actions/x/action.yml': pin('b', 'v4.1.0', 'github/codeql-action/analyze'),
  });
  assert.deepEqual(names(added), ['github/codeql-action']);

  assert.deepEqual(actionDowngrades(base, { '.github/workflows/ci.yml': pin('c', 'v4.39.5') }), []);
});

test('a changed pin that drops its version comment fails as unprovable', () => {
  const findings = actionDowngrades(
    { '.github/workflows/ci.yml': pin('a', 'v7.0.1', 'actions/checkout') },
    { '.github/workflows/ci.yml': pin('b', '', 'actions/checkout') },
  );
  assert.deepEqual(names(findings), ['actions/checkout']);
});

const lockOf = (packages) => ({ lockfileVersion: 3, packages });

test('a direct dependency that resolves lower in the lockfile fails', () => {
  const base = lockOf({
    'apps/a': { dependencies: { lib: '^1.0.0' } },
    'node_modules/lib': { version: '1.5.0' },
  });
  const head = lockOf({
    'apps/a': { dependencies: { lib: '^1.0.0' } },
    'node_modules/lib': { version: '1.4.0' },
  });
  assert.deepEqual(names(directLockDowngrades(base, head)), ['lib']);
});

test('the lockfile report sees a transitive downgrade and ignores a pure hoisting move', () => {
  const base = lockOf({
    'apps/a': { dependencies: { parent: '^1.0.0' } },
    'node_modules/parent': { version: '1.0.0', dependencies: { child: '^2.0.0' } },
    'node_modules/child': { version: '2.3.0' },
  });
  const lowered = lockOf({
    'apps/a': { dependencies: { parent: '^1.0.0' } },
    'node_modules/parent': { version: '1.1.0', dependencies: { child: '^2.0.0' } },
    'node_modules/child': { version: '2.1.0' },
  });
  assert.ok(lockDowngrades(base, lowered).some((finding) => finding.name === 'child'));
  assert.deepEqual(directLockDowngrades(base, lowered), []);

  const hoisted = lockOf({
    'apps/a': { dependencies: { parent: '^1.0.0' } },
    'node_modules/parent': { version: '1.0.0', dependencies: { child: '^2.0.0' } },
    'node_modules/parent/node_modules/child': { version: '2.3.0' },
  });
  assert.deepEqual(lockDowngrades(base, hoisted), []);
});

test('a lockfile that resolves a direct dependency below its manifest spec fails', () => {
  // main on 2026-11-30: the manifest asked for ^1.65.1 while the lockfile, its
  // own workspace record included, still said ^1.64.1 and held 1.64.1.
  // `npm ci --dry-run` accepted it, so only the real manifest shows the gap.
  const stale = lockOf({
    'apps/a': { devDependencies: { runner: '^1.64.1', fine: '^2.0.0', local: '*' } },
    'apps/a/node_modules/runner': { version: '1.64.1' },
    'node_modules/fine': { version: '2.4.0' },
    'node_modules/local': { version: '0.0.1' },
  });
  const manifests = manifest({
    devDependencies: { runner: '^1.65.1', fine: '^2.0.0', local: '*' },
  });
  const findings = lockBelowSpec(stale, manifests);
  assert.deepEqual(names(findings), ['runner']);
  assert.equal(findings[0].to, '1.64.1');
});

test('the committed lockfile satisfies every spec its workspaces declare', () => {
  const read = (rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
  const lock = read('package-lock.json');
  const manifests = Object.fromEntries(
    Object.keys(lock.packages)
      .filter((path) => !path.includes('node_modules'))
      .map((path) => (path ? `${path}/package.json` : 'package.json'))
      .map((file) => [file, read(file)]),
  );
  assert.deepEqual(lockBelowSpec(lock, manifests), []);
});

test('a waiver needs a reason, an approver and an unexpired date', () => {
  const findings = [{ name: 'lib', from: '^2.0.0', to: '^1.9.0', where: 'x' }];
  const waiver = {
    name: 'lib',
    to: '^1.9.0',
    reason: 'compromised release',
    approvedBy: 'owner',
    expires: '2027-01-01',
  };
  const today = '2026-11-30';
  assert.deepEqual(applyWaivers(findings, [waiver], today).blocking, []);
  assert.equal(applyWaivers(findings, [{ ...waiver, reason: '' }], today).blocking.length, 1);
  assert.equal(applyWaivers(findings, [{ ...waiver, approvedBy: '' }], today).blocking.length, 1);
  assert.equal(
    applyWaivers(findings, [{ ...waiver, expires: '2026-11-29' }], today).blocking.length,
    1,
  );
  assert.equal(applyWaivers(findings, [{ ...waiver, to: '^1.8.0' }], today).blocking.length, 1);
});

function throwawayRepo(t) {
  const root = mkdtempSync(join(tmpdir(), 'no-downgrade-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=probe', '-c', 'user.email=probe@example.invalid', ...args],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
  const write = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  const versions = (playwright, action) => {
    write(
      'apps/claw-frontend/package.json',
      JSON.stringify({ devDependencies: { '@playwright/test': playwright } }),
    );
    write('.github/workflows/ci.yml', pin(action === 'v4.39.4' ? 'a' : 'b', action));
  };
  git('init', '--quiet', '--initial-branch=main');
  versions('^1.65.1', 'v4.39.4');
  git('add', '.');
  git('commit', '--quiet', '-m', 'base');
  return { root, git, versions };
}

test('a deliberate downgrade is caught in the working tree, the index and a commit', (t) => {
  const { root, git, versions } = throwawayRepo(t);
  const base = git('rev-parse', 'HEAD');
  const found = (head) => names(checkRange({ root, base, head }).blocking).sort();
  const both = ['@playwright/test', 'github/codeql-action'];

  assert.deepEqual(found('worktree'), []);
  versions('^1.64.1', 'v4.39.3');
  assert.deepEqual(found('worktree'), both);
  assert.deepEqual(found('index'), [], 'nothing is staged yet');
  git('add', '.');
  assert.deepEqual(found('index'), both);
  git('commit', '--quiet', '-m', 'down');
  assert.deepEqual(found(git('rev-parse', 'HEAD')), both);
  assert.match(downgradeProblem([`${base}..HEAD`], { root }), /@playwright\/test.*1\.64\.1/su);
});

test('raising a spec without moving the lockfile is caught in a commit', (t) => {
  const { root, git, versions } = throwawayRepo(t);
  const lock = lockOf({
    'apps/claw-frontend': { devDependencies: { '@playwright/test': '^1.65.1' } },
    'node_modules/@playwright/test': { version: '1.65.1' },
  });
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify(lock));
  git('add', '.');
  git('commit', '--quiet', '-m', 'lock');
  const base = git('rev-parse', 'HEAD');
  versions('^1.66.0', 'v4.39.4');
  git('add', '.');
  const staged = checkRange({ root, base, head: 'index' }).blocking;
  assert.deepEqual(names(staged), ['@playwright/test']);
  assert.equal(staged[0].to, '1.65.1');
});

test('a branch that is only behind its base is not a downgrade (merge-base)', (t) => {
  const { root, git, versions } = throwawayRepo(t);
  git('checkout', '--quiet', '-b', 'topic');
  git('commit', '--quiet', '--allow-empty', '-m', 'topic work');
  git('checkout', '--quiet', 'main');
  versions('^1.66.0', 'v4.39.4');
  git('commit', '--quiet', '-am', 'main moves up');
  assert.equal(downgradeProblem(['main..topic'], { root }), null);
});

test('an unknown base fails loudly instead of passing an empty comparison', (t) => {
  const { root } = throwawayRepo(t);
  assert.throws(() => checkRange({ root, base: 'no-such-ref', head: 'worktree' }), /no-such-ref/u);
});

test('the command exits 1 on a downgrade and 0 on a clean tree', (t) => {
  const { root, versions } = throwawayRepo(t);
  const cli = () =>
    execFileSync(
      process.execPath,
      [repoPath('tools/deps/no-downgrade.mjs'), '--base=HEAD', `--root=${root}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  assert.match(cli(), /no dependency or action moved down/u);
  versions('^1.64.1', 'v4.39.4');
  assert.throws(cli, (error) => error.status === 1 && /@playwright\/test/u.test(error.stderr));
});

test('the commit hook, the push hook, CI and the gate registry all run the check', () => {
  const read = (rel) => readFileSync(repoPath(rel), 'utf8');
  assert.match(
    read('tools/gates/pre-commit.mjs'),
    /checkRange\(\{ base: 'HEAD', head: 'index' \}\)/u,
  );
  assert.match(read('tools/gates/pre-push.mjs'), /downgradeProblem\(ranges\)/u);
  assert.match(read('.github/workflows/ci.yml'), /node tools\/deps\/no-downgrade\.mjs --base=/u);
  assert.match(read('tools/gates/registry.mjs'), /id: 'dependency-no-downgrade'/u);
});
