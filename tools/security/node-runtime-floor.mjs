#!/usr/bin/env node
// The one place for the Node.js version. `.nvmrc` holds the exact release and is the only hand-edited
// file; everything else is generated from it or reads it. The floors below are the oldest patched
// release per supported line (Node.js security releases up to 2026-12-17, CVE-2026-143945).
//
//   npm run node:bump -- <x.y.z>   write .nvmrc, then sync
//   npm run node:sync              regenerate docker/node-runtime.yml and the Dockerfile lines
//   npm run node:check             fail when anything drifted from .nvmrc
//   ... node-runtime-floor.mjs --latest    fail when a newer security release of this major exists
//   ... node-runtime-floor.mjs --running   fail if a running claw-* container is below the floor
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { isMain, repoPath } from '../lib/repo.mjs';
import { GIT_MAX_BUFFER_BYTES } from '../lib/git.mjs';

export const FLOORS = { 22: [24, 0], 24: [24, 0], 26: [15, 1] };

export const ENGINES_RANGE = Object.entries(FLOORS)
  .map(([major, [minor, patch]], index, all) =>
    index === all.length - 1 ? `>=${major}.${minor}.${patch}` : `^${major}.${minor}.${patch}`,
  )
  .join(' || ');

/** True when `version` (with or without a leading v) is at or above its line's floor. */
export function meetsFloor(version) {
  const [major, minor, patch] = version.replace(/^v/u, '').split('.').map(Number);
  const lines = Object.keys(FLOORS).map(Number);
  if (major > Math.max(...lines)) return true;
  const floor = FLOORS[major];
  if (!floor) return false;
  return minor > floor[0] || (minor === floor[0] && patch >= floor[1]);
}

export const COMPOSE_FILE = 'docker/node-runtime.yml';
const COMPOSE_NAME = /^docker\/docker-compose\.[^/]*\.ya?ml$/u;
const EXTENDS_BLOCK = '    extends:\n      file: node-runtime.yml\n      service: node-runtime\n';

/** The exact release in `.nvmrc`; anything else, or a release below its floor, is refused. */
export function pinnedVersion(source = readFileSync(repoPath('.nvmrc'), 'utf8')) {
  const version = source.trim();
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error(`.nvmrc must hold one exact release such as 26.15.1, not "${version}"`);
  }
  if (!meetsFloor(version)) {
    throw new Error(`.nvmrc ${version} is below the patched floor (${ENGINES_RANGE})`);
  }
  return version;
}

export function composeSource(version) {
  return [
    '# GENERATED from .nvmrc by `npm run node:sync`. Do not edit.',
    '# Every compose service that builds a Node image extends this one.',
    'services:',
    '  node-runtime:',
    '    build:',
    '      args:',
    `        NODE_VERSION: '${version}'`,
    '',
  ].join('\n');
}

const GLOBAL_ARG = 'ARG NODE_VERSION';
const GLOBAL_ARG_COMMENT =
  '# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.';

/** Fails the build when the base image is not exactly the release that was asked for. */
export const DOCKER_GUARD_LINE =
  `RUN node -e "if(process.versions.node!==process.env.NODE_VERSION)` +
  `{console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"`;

const NODE_FROM = /^FROM node:(?:\$\{NODE_VERSION\}|[\w.]+?)(-[a-z][\w.-]*)?( AS \S+)?$/u;
const OLD_STAGE_LINE = /^(?:ARG NODE_VERSION\b|RUN node -e .*(?:NODE_VERSION| floor'))/u;

/** Rewrites every Node base stage to the shared version, followed by its guard. */
export function withNodeVersion(dockerfile) {
  const eol = dockerfile.includes('\r\n') ? '\r\n' : '\n';
  const lines = dockerfile.split(/\r?\n/u);
  if (!lines.some((line) => NODE_FROM.test(line))) return dockerfile;
  const out = [];
  let seenFrom = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith('FROM ') && !seenFrom) {
      seenFrom = true;
      if (!out.includes(GLOBAL_ARG)) out.push(GLOBAL_ARG_COMMENT, GLOBAL_ARG);
    }
    const from = NODE_FROM.exec(line);
    if (!from) {
      out.push(line);
      continue;
    }
    out.push(`FROM node:\${NODE_VERSION}${from[1] ?? ''}${from[2] ?? ''}`);
    out.push(GLOBAL_ARG, DOCKER_GUARD_LINE);
    while (OLD_STAGE_LINE.test(lines[index + 1] ?? '')) index += 1;
  }
  return out.join(eol);
}

/** Tracked files, plus new ones git does not ignore, so a file is checked before its first commit. */
export function repositoryFiles() {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repoPath(),
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER_BYTES,
  })
    .split('\n')
    .filter((file) => file !== '' && existsSync(repoPath(file)));
}

const isDockerfile = (file) => /(^|\/)Dockerfile[^/]*$/u.test(file);
const read = (file) => readFileSync(repoPath(file), 'utf8').replace(/\r\n/gu, '\n');

/** Compose services that build a Node Dockerfile without taking the shared version. */
export function servicesWithoutRuntime(compose, isNodeDockerfile) {
  const section = compose.replace(/\r\n/gu, '\n').split(/^services:[ \t]*\n/mu)[1] ?? '';
  const body = section.split(/^(?=[^\s#])/mu)[0];
  return body
    .split(/^(?= {2}[\w.-]+:[ \t]*$)/mu)
    .filter((block) => {
      const dockerfile = /^\s+dockerfile:\s*(\S+)/mu.exec(block)?.[1];
      return dockerfile && isNodeDockerfile(dockerfile) && !block.includes(EXTENDS_BLOCK);
    })
    .map((block) => /^ {2}([\w.-]+):/u.exec(block)?.[1]);
}

// Files that decide which Node runs. Tests are left out: they hold image names as sample data.
const RUNTIME_FILE =
  /(^|\/)Dockerfile[^/]*$|^(?:docker|scripts|infra|\.github)\/.*\.(?:ya?ml|sh|mjs)$|^tools\/(?!.*__tests__\/).*(?:\.mjs|\.sh)$|^scripts\/.*\.ps1$/u;
// Scripts and configuration anywhere else. Product code (src/), docs and history hold versions as data.
const SCRIPT_OR_CONFIG =
  /(^|\/)(?:Makefile|package\.json)$|\.(?:sh|bash|ps1|ya?ml|toml|conf|mjs|cjs|js|mts|ts)$/u;
const NOT_RUNNABLE = /(^|\/)(?:docs|src|__tests__|tests?|e2e|\.ai)\/|\.(?:spec|test|e2e)\.[a-z]+$/u;

/** True when a file can decide which Node runs, so it must not name a version of its own. */
export const isRuntimeFile = (file) =>
  RUNTIME_FILE.test(file) || (SCRIPT_OR_CONFIG.test(file) && !NOT_RUNNABLE.test(file));

const OWN_VERSION = new RegExp(
  [
    String.raw`\bnode:(?:\d|(?:lts|current|latest|slim|alpine|bookworm)\b)`,
    String.raw`\bnode-version:[ \t]*['"]?\d`,
    String.raw`\bNODE_VERSION['"]?[ \t]*[:=][ \t]*['"]?\d`,
    // A version manager or an installer that is told a release: `nvm install 24`, `volta pin node@24`.
    String.raw`\b(?:nvm|fnm)[ \t]+(?:install|use|exec|run|alias[ \t]+default)[ \t]+['"]?(?:v?\d|--lts\b)`,
    String.raw`\bvolta[ \t]+(?:install|pin)[ \t]+node@\d`,
    String.raw`\bsetup_\d+\.x\b`,
  ].join('|'),
  'u',
);
const SELF = 'tools/security/node-runtime-floor.mjs';

/** True when a file names its own Node version instead of taking it from `.nvmrc`. */
export const namesOwnVersion = (source) => OWN_VERSION.test(source);

/** Everything that no longer agrees with `.nvmrc`; empty when the repository is in step. */
export function driftProblems() {
  let version;
  try {
    version = pinnedVersion();
  } catch (error) {
    return [error.message];
  }
  const problems = [];
  if (!existsSync(repoPath(COMPOSE_FILE)) || read(COMPOSE_FILE) !== composeSource(version)) {
    problems.push(`${COMPOSE_FILE} does not match .nvmrc (npm run node:sync)`);
  }
  const files = repositoryFiles();
  const nodeDockerfiles = new Set();
  for (const file of files.filter(isDockerfile)) {
    const source = readFileSync(repoPath(file), 'utf8');
    if (withNodeVersion(source) !== source) {
      problems.push(`${file} does not take its Node version from NODE_VERSION (npm run node:sync)`);
    }
    if (/^FROM node:/mu.test(source)) nodeDockerfiles.add(file);
  }
  for (const file of files.filter((name) => COMPOSE_NAME.test(name))) {
    for (const service of servicesWithoutRuntime(read(file), (path) => nodeDockerfiles.has(path))) {
      problems.push(`${file}: ${service} builds a Node image without "extends: node-runtime"`);
    }
  }
  for (const file of files.filter(
    (name) => name !== SELF && name !== COMPOSE_FILE && isRuntimeFile(name),
  )) {
    if (namesOwnVersion(read(file))) problems.push(`${file} names its own Node version`);
  }
  return problems;
}

function sync() {
  const version = pinnedVersion();
  writeFileSync(repoPath(COMPOSE_FILE), composeSource(version));
  for (const file of repositoryFiles().filter(isDockerfile)) {
    const before = readFileSync(repoPath(file), 'utf8');
    const after = withNodeVersion(before);
    if (after !== before) writeFileSync(repoPath(file), after);
  }
}

function bump(version = '') {
  writeFileSync(repoPath('.nvmrc'), `${pinnedVersion(version)}\n`);
  sync();
  console.log(`Node ${version}: now run npm run node:check`);
}

const parts = (version) => version.replace(/^v/u, '').split('.').map(Number);
const isNewer = (a, b) => {
  const [left, right] = [parts(a), parts(b)];
  const at = left.findIndex((value, index) => value !== right[index]);
  return at !== -1 && left[at] > right[at];
};

/** Security releases of the pinned major that are newer than the pin, from nodejs.org's index. */
export function newerSecurityReleases(index, current) {
  return index
    .filter((release) => release.security === true)
    .map((release) => release.version.replace(/^v/u, ''))
    .filter((version) => parts(version)[0] === parts(current)[0] && isNewer(version, current));
}

async function checkLatest() {
  const response = await fetch('https://nodejs.org/dist/index.json', {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`nodejs.org answered ${response.status}`);
  const current = pinnedVersion();
  const newer = newerSecurityReleases(await response.json(), current);
  if (newer.length === 0) return console.log(`ok    no newer security release than ${current}`);
  console.error(`Security releases newer than ${current}: ${newer.join(', ')}`);
  console.error(`Run: npm run node:bump -- ${newer[0]}`);
  process.exitCode = 1;
}

function checkRunningContainers() {
  const names = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' })
    .split('\n')
    .filter((name) => name.startsWith('claw-'));
  let below = 0;
  for (const name of names) {
    let version;
    try {
      version = execFileSync('docker', ['exec', name, 'node', '-p', 'process.version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      continue;
    }
    const ok = meetsFloor(version);
    if (!ok) below += 1;
    console.log(`${ok ? 'ok   ' : 'BELOW'} ${name} ${version}`);
  }
  process.exitCode = below === 0 ? 0 : 1;
}

if (isMain(import.meta.url)) {
  const [flag, value] = process.argv.slice(2);
  if (flag === '--sync') sync();
  else if (flag === '--bump') bump(value);
  else if (flag === '--latest') await checkLatest();
  else if (flag === '--running') checkRunningContainers();
  else if (flag === '--check') {
    const problems = driftProblems();
    for (const problem of problems) console.error(problem);
    console.log(problems.length === 0 ? `ok    Node ${pinnedVersion()} everywhere` : 'FAILED');
    process.exitCode = problems.length === 0 ? 0 : 1;
  } else console.log(`engines: ${ENGINES_RANGE}\n${DOCKER_GUARD_LINE}`);
}
