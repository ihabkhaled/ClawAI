// The dev server must be nodemon's direct child. `--exec "npm run build && node dist/main.js"` put
// it behind `sh -c`; the dev images have no `ps`, nodemon's /proc fallback misses a child whose PID
// sorts before its parent's as text, and the old node lived on holding the port: EADDRINUSE, and the
// old code kept answering (seen again 2026-11-30, one server orphaned for 19 hours).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { repoPath } from '../lib/repo.mjs';

const RUNNER = repoPath('tools', 'dev', 'serve-dev.mjs');
const RUNNER_ARGUMENT = '../../tools/dev/serve-dev.mjs';
const NO_POSIX_SIGNALS =
  process.platform === 'win32' && 'Windows has no POSIX signals; CI runs this';

const services = readdirSync(repoPath('apps')).filter((name) =>
  existsSync(repoPath('apps', name, 'docker-entrypoint.dev.sh')),
);
const read = (...parts) => readFileSync(repoPath(...parts), 'utf8');

/** What is wrong with a dev script that runs nodemon; empty when nothing is. */
export function devScriptProblems(script) {
  const problems = [];
  if (/--exec\b|(?:^|\s)-x\s/u.test(script)) {
    problems.push('--exec makes nodemon start the server through `sh -c`');
  }
  if (/&&|\|\||;/u.test(script)) {
    problems.push('a shell chain leaves the server behind a shell');
  }
  if (/dist\/main/u.test(script)) {
    problems.push('the server must be started by the dev runner');
  }
  if (!script.endsWith(` ${RUNNER_ARGUMENT}`)) {
    problems.push(`must end with ${RUNNER_ARGUMENT}, which nodemon forks directly`);
  }
  if (!script.includes('--signal SIGTERM')) {
    problems.push('must stop the server with SIGTERM');
  }
  return problems;
}

test('the check fails on the pattern that orphaned the old server', () => {
  const base = 'nodemon --watch src --signal SIGTERM';
  assert.notDeepEqual(devScriptProblems(`${base} --exec "npm run build && node dist/main.js"`), []);
  assert.notDeepEqual(
    devScriptProblems(`${base} --exec "npm run build && exec node dist/main.js"`),
    [],
  );
  assert.notDeepEqual(devScriptProblems(`${base} -x "node dist/main.js"`), []);
  assert.notDeepEqual(devScriptProblems(`${base} dist/main.js`), []);
  assert.deepEqual(devScriptProblems(`${base} ${RUNNER_ARGUMENT}`), []);
});

test('every backend dev script lets nodemon fork the one dev runner', () => {
  assert.ok(services.length >= 22, `only ${String(services.length)} services found`);
  for (const name of services) {
    const { scripts } = JSON.parse(read('apps', name, 'package.json'));
    assert.ok(scripts.dev.startsWith('nodemon '), `${name}: dev script does not run nodemon`);
    assert.deepEqual(devScriptProblems(scripts.dev), [], name);
  }
});

test('no workspace dev script runs nodemon any other way', () => {
  for (const name of readdirSync(repoPath('apps'))) {
    const manifest = repoPath('apps', name, 'package.json');
    if (!existsSync(manifest)) {
      continue;
    }
    const dev = JSON.parse(readFileSync(manifest, 'utf8')).scripts?.dev ?? '';
    if (dev.includes('nodemon')) {
      assert.deepEqual(devScriptProblems(dev), [], name);
    }
  }
});

test('every dev entrypoint hands over with exec and starts no server of its own', () => {
  for (const name of services) {
    const entrypoint = read('apps', name, 'docker-entrypoint.dev.sh');
    assert.match(entrypoint, /^exec npm run dev$/mu, name);
    assert.doesNotMatch(entrypoint, /node\s+\S*dist\/main|nodemon\s+-|&\s*$/mu, name);
    assert.doesNotMatch(read('apps', name, 'Dockerfile.dev'), /dist\/main|nodemon/u, name);
  }
});

test('every backend dev container mounts the tools directory that holds the runner', () => {
  const compose = read('docker', 'docker-compose.dev.services.yml');
  for (const name of services) {
    const source = `- ../apps/${name}/src:/app/apps/${name}/src`;
    const start = compose.indexOf(source);
    assert.notEqual(start, -1, `${name} does not mount its source`);
    const end = compose.indexOf('\n    command:', start);
    const block = compose.slice(compose.lastIndexOf('\n    volumes:', start), end);
    assert.ok(block.includes('- ../tools:/app/tools:ro'), `${name} does not mount ../tools`);
  }
});

test('production starts the built server and never the dev runner', () => {
  for (const name of services) {
    assert.doesNotMatch(read('apps', name, 'Dockerfile'), /serve-dev|nodemon/u, name);
  }
  assert.doesNotMatch(read('docker', 'docker-compose.prod.services.yml'), /serve-dev|nodemon/u);
  assert.doesNotMatch(read('scripts', 'docker-entrypoint.prod.sh'), /serve-dev|nodemon/u);
});

/** A throwaway workspace with its own build script and built server. */
function workspace({ build, server }) {
  const dir = mkdtempSync(join(tmpdir(), 'serve-dev-'));
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'serve-dev-fixture',
      private: true,
      type: 'module',
      scripts: { build },
    }),
  );
  mkdirSync(join(dir, 'dist'));
  writeFileSync(join(dir, 'dist', 'main.js'), server);
  return dir;
}

function start(dir) {
  const child = spawn(process.execPath, [RUNNER], { cwd: dir, windowsHide: true });
  const run = { child, output: '' };
  child.stdout.on('data', (data) => (run.output += data));
  child.stderr.on('data', (data) => (run.output += data));
  run.exited = once(child, 'close');
  return run;
}

/** Waits for a line the fixture PRINTS. npm echoes the script text first, so patterns need digits. */
async function until(run, pattern) {
  const deadline = Date.now() + 30_000;
  while (!pattern.test(run.output)) {
    assert.ok(
      Date.now() < deadline && run.child.exitCode === null,
      `never saw ${String(pattern)}: ${run.output}`,
    );
    await sleep(50);
  }
  return pattern.exec(run.output);
}

const SERVING = /serving pid=\d+/u;

async function withRun(fixture, body) {
  const dir = workspace(fixture);
  const run = start(dir);
  try {
    await body(run, dir);
  } finally {
    // A build left behind by a failed assertion holds the pipes open, and this would hang.
    for (const [, pid] of run.output.matchAll(/^building (\d+)/gmu)) {
      if (isRunning(Number(pid))) {
        process.kill(Number(pid), 'SIGKILL');
      }
    }
    run.child.kill('SIGKILL');
    run.child.stdout.destroy();
    run.child.stderr.destroy();
    await run.exited;
    rmSync(dir, { recursive: true, force: true });
  }
}

const SERVER_PRINTS_PID = 'console.log(`serving pid=${process.pid}`); setInterval(() => {}, 1000);';

test('the server runs in the process nodemon started, not in a child of it', async () => {
  await withRun({ build: 'node -e 0', server: SERVER_PRINTS_PID }, async (run) => {
    await until(run, SERVING);
    assert.match(run.output, new RegExp(`serving pid=${String(run.child.pid)}\\b`, 'u'));
  });
});

test('a failed build starts no server and keeps the exit code', async () => {
  await withRun({ build: 'node -e "process.exit(3)"', server: SERVER_PRINTS_PID }, async (run) => {
    const [code] = await run.exited;
    assert.notEqual(code, 0);
    assert.doesNotMatch(run.output, /serving pid=/u);
  });
});

test(
  'SIGTERM ends a server that does not handle it at once',
  { skip: NO_POSIX_SIGNALS },
  async () => {
    await withRun({ build: 'node -e 0', server: SERVER_PRINTS_PID }, async (run) => {
      await until(run, SERVING);
      const sent = Date.now();
      run.child.kill('SIGTERM');
      const [, signal] = await run.exited;
      assert.equal(signal, 'SIGTERM');
      assert.ok(Date.now() - sent < 3000);
    });
  },
);

test(
  'SIGTERM lets a draining server finish its shutdown work',
  { skip: NO_POSIX_SIGNALS },
  async () => {
    const server = `console.log('serving pid=' + process.pid); const held = setInterval(() => {}, 1000);
    process.on('SIGTERM', () => setTimeout(() => { console.log('drained'); clearInterval(held); }, 500));`;
    await withRun({ build: 'node -e 0', server }, async (run) => {
      await until(run, SERVING);
      run.child.kill('SIGTERM');
      await run.exited;
      assert.match(run.output, /drained/u);
    });
  },
);

test('a server that never finishes draining is ended', { skip: NO_POSIX_SIGNALS }, async () => {
  const server = `console.log('serving pid=' + process.pid); setInterval(() => {}, 1000);
    process.on('SIGTERM', () => {});`;
  await withRun({ build: 'node -e 0', server }, async (run) => {
    await until(run, SERVING);
    const sent = Date.now();
    run.child.kill('SIGTERM');
    const [code] = await run.exited;
    assert.equal(code, 0);
    assert.ok(Date.now() - sent < 12_000);
  });
});

test(
  'SIGTERM during the build stops every build process and starts no server',
  { skip: NO_POSIX_SIGNALS },
  async () => {
    const build = 'node -e "console.log(\'building \' + process.pid); setInterval(() => {}, 1000)"';
    await withRun({ build, server: SERVER_PRINTS_PID }, async (run) => {
      const [, printed] = await until(run, /^building (\d+)/mu);
      const builder = Number(printed);
      run.child.kill('SIGTERM');
      const [, signal] = await run.exited;
      assert.equal(signal, 'SIGTERM');
      assert.doesNotMatch(run.output, /serving pid=/u);
      await sleep(200);
      assert.equal(isRunning(builder), false, 'the build kept running after the runner left');
    });
  },
);

/**
 * Whether a Linux or macOS process still runs. A zombie does not: it is dead and only waits to be
 * reaped, which `npm` as PID 1 of a dev container never does, and `kill(pid, 0)` succeeds on it.
 */
function isRunning(pid) {
  const status = `/proc/${String(pid)}/status`;
  if (existsSync('/proc/self/status')) {
    return existsSync(status) && !/^State:\s+Z/mu.test(readFileSync(status, 'utf8'));
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
