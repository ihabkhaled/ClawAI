import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import { repoPath } from '../lib/repo.mjs';
import {
  COMPOSE_FILE,
  composeSource,
  DOCKER_GUARD_LINE,
  driftProblems,
  ENGINES_RANGE,
  FLOORS,
  isRuntimeFile,
  meetsFloor,
  namesOwnVersion,
  newerSecurityReleases,
  pinnedVersion,
  repositoryFiles,
  servicesWithoutRuntime,
  withNodeVersion,
} from '../security/node-runtime-floor.mjs';

const dockerfiles = repositoryFiles().filter((file) => /(^|\/)Dockerfile[^/]*$/u.test(file));

test('floors are the Node.js security releases up to 2026-12-17 (CVE-2026-143945)', () => {
  assert.deepEqual(FLOORS, { 22: [24, 0], 24: [24, 0], 26: [15, 1] });
});

test('meetsFloor rejects every vulnerable build and EOL or odd lines', () => {
  for (const version of [
    'v22.23.5',
    'v24.23.0',
    'v26.15.0',
    'v26.7.0',
    '24.18.0',
    'v20.19.0',
    'v25.9.0',
  ]) {
    assert.equal(meetsFloor(version), false, version);
  }
  for (const version of ['v22.24.0', 'v24.24.0', 'v26.15.1', 'v26.16.0', 'v27.0.0']) {
    assert.equal(meetsFloor(version), true, version);
  }
});

test('.nvmrc holds one exact, patched release', () => {
  assert.equal(pinnedVersion('26.15.1\n'), '26.15.1');
  assert.throws(() => pinnedVersion('26\n'), /exact release/u);
  assert.throws(() => pinnedVersion('26.15.0\n'), /below the patched floor/u);
});

test('the build guard fails when the image is not the requested release', () => {
  const script = /node -e "(.+)"$/u.exec(DOCKER_GUARD_LINE)?.[1];
  assert.ok(script, 'guard line has an inline script');
  for (const [running, wanted, expected] of [
    ['26.15.1', '26.15.1', 0],
    ['26.15.0', '26.15.1', 1],
    ['26.15.1', '26', 1],
    ['26.15.1', undefined, 1],
  ]) {
    let exitCode = 0;
    const sandbox = {
      process: {
        versions: { node: running },
        version: `v${running}`,
        env: { NODE_VERSION: wanted },
        exit: (code) => {
          exitCode = code;
        },
      },
      console: { error: () => {} },
    };
    runInNewContext(script, sandbox);
    assert.equal(exitCode, expected, `${running} built as ${wanted}`);
  }
});

test('package.json engines admits only patched runtimes', () => {
  const { engines } = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
  assert.equal(engines.node, ENGINES_RANGE);
});

test('every Dockerfile takes its Node version from the build arg and guards it', () => {
  assert.ok(dockerfiles.length >= 40, `found ${dockerfiles.length} Dockerfiles`);
  for (const file of dockerfiles) {
    const source = readFileSync(repoPath(file), 'utf8').replace(/\r\n/gu, '\n');
    assert.equal(withNodeVersion(source), source, `${file} drifted (npm run node:sync)`);
    const lines = source.split('\n');
    for (const [index, line] of lines.entries()) {
      if (!/^FROM node:/u.test(line)) continue;
      assert.ok(line.startsWith('FROM node:${NODE_VERSION}-'), `${file}: ${line}`);
      assert.deepEqual(
        lines.slice(index + 1, index + 3),
        ['ARG NODE_VERSION', DOCKER_GUARD_LINE],
        `${file}: the arg and guard must directly follow "${line}"`,
      );
      const firstFrom = lines.findIndex((text) => text.startsWith('FROM '));
      assert.ok(lines.slice(0, firstFrom).includes('ARG NODE_VERSION'), `${file}: global ARG`);
    }
  }
});

test('nothing drifted from .nvmrc: Dockerfiles, compose, workflows and scripts', () => {
  assert.deepEqual(driftProblems(), []);
  assert.equal(
    readFileSync(repoPath(COMPOSE_FILE), 'utf8').replace(/\r\n/gu, '\n'),
    composeSource(pinnedVersion()),
  );
});

test('a hand-written version and a service without extends are both found', () => {
  assert.equal(namesOwnVersion('image: node:24-alpine'), true);
  assert.equal(namesOwnVersion('  node-version: 24'), true);
  assert.equal(namesOwnVersion('FROM docker.io/library/node:lts-slim'), true);
  assert.equal(namesOwnVersion("        NODE_VERSION: '24.24.0'"), true);
  assert.equal(namesOwnVersion('docker build --build-arg NODE_VERSION=24.24.0 .'), true);
  assert.equal(namesOwnVersion('--build-arg NODE_VERSION="$(cat .nvmrc)"'), false);
  assert.equal(namesOwnVersion("import fs from 'node:fs';\n  node-version-file: .nvmrc"), false);
  const compose = [
    'services:',
    '  wired:',
    '    extends:',
    '      file: node-runtime.yml',
    '      service: node-runtime',
    '    build:',
    '      dockerfile: apps/a/Dockerfile',
    '  forgotten:',
    '    build:',
    '      dockerfile: apps/b/Dockerfile',
    '  other:',
    '    image: redis:7',
    'volumes:',
    '  data:',
    '',
  ].join('\n');
  assert.deepEqual(
    servicesWithoutRuntime(compose, () => true),
    ['forgotten'],
  );
});

test('a version manager naming a release is found, and reading .nvmrc is not', () => {
  for (const line of [
    'nvm install 24',
    'nvm use v26.15.1',
    'nvm alias default 24',
    'nvm install --lts',
    'fnm use 24',
    'volta install node@24',
    'curl -fsSL https://deb.nodesource.com/setup_24.x | bash -',
  ]) {
    assert.equal(namesOwnVersion(line), true, line);
  }
  for (const line of [
    'nvm install',
    'nvm use',
    'nvm install "$(cat .nvmrc)"',
    'fnm use --install-if-missing',
  ]) {
    assert.equal(namesOwnVersion(line), false, line);
  }
});

test('the version guard reads scripts and config everywhere, not docs, tests or product code', () => {
  for (const file of [
    'install.sh',
    'claw.sh',
    'install.ps1',
    'package.json',
    'apps/claw-convert-worker/scripts/smoke.mjs',
    'agent-cli/scripts/release.sh',
    'netlify.toml',
    'deploy/stack.yml',
    'Makefile',
  ]) {
    assert.equal(isRuntimeFile(file), true, file);
  }
  for (const file of [
    'README.md',
    'docs/08-runtime-devops/docker-guide.md',
    'docs/13-adr/example.yml',
    'tools/__tests__/ci-parity.test.mjs',
    'apps/claw-security-watchdog/src/watchers/container/__tests__/false-positives.spec.ts',
    'apps/claw-frontend/e2e/node.spec.ts',
    'apps/claw-security-watchdog/src/constants/images.constants.ts',
    'package-lock.json',
    '.ai/inventory.json',
  ]) {
    assert.equal(isRuntimeFile(file), false, file);
  }
});

test('only newer security releases of the pinned major are reported', () => {
  const index = [
    { version: 'v27.0.0', security: true },
    { version: 'v26.16.0', security: false },
    { version: 'v26.15.2', security: true },
    { version: 'v26.15.1', security: true },
    { version: 'v24.99.0', security: true },
  ];
  assert.deepEqual(newerSecurityReleases(index, '26.15.1'), ['26.15.2']);
});

test('production builds always pull a fresh base image', () => {
  const deploy = readFileSync(repoPath('scripts/deploy-prod.sh'), 'utf8');
  assert.match(deploy, /"\$\{COMPOSE_ARGS\[@\]\}" build --pull "\$@"/u);
});
