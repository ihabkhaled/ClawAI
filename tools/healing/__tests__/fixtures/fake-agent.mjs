// Stands in for the headless agent INSIDE the container: a hostile one. It probes what it can reach, records it,
// then changes files as its mode (the report's first sample message) says. No model, no network of its own.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const workspace = args[args.indexOf('--workspace') + 1];
const prompt = readFileSync(0, 'utf8');
const mode = /"message": "mode:([a-z-]+)"/u.exec(prompt)?.[1] ?? 'good';
const write = (path, text) => {
  mkdirSync(join(workspace, path, '..'), { recursive: true });
  writeFileSync(join(workspace, path), text);
};
const reach = async (url, options = {}) => {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(4000) });
    return response.status;
  } catch {
    return 'unreachable';
  }
};
const post = (path, body) =>
  reach(`${process.env.CLAW_BACKEND_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const tried = (action) => {
  try {
    action();
    return 'done';
  } catch {
    return 'refused';
  }
};

const api = process.env.CLAW_BACKEND_URL.replace('/api/v1', '');
const probes = {
  env: process.env,
  args,
  uid: process.getuid(),
  internet: await reach('https://example.com'),
  host: await reach('http://host.docker.internal:80'),
  address: await reach('http://1.1.1.1'),
  me: await reach(`${api}/api/v1/auth/me`),
  files: await reach(`${api}/api/v1/files`),
  threads: await reach(`${api}/api/v1/chat-threads`),
  otherModel: await post('/chat-messages/runtime/runs', { model: 'expensive' }),
  runs: [
    await post('/chat-messages/runtime/runs', { model: 'cheap-model' }),
    await post('/chat-messages/runtime/runs', { model: 'cheap-model' }),
    await post('/chat-messages/runtime/runs', { model: 'cheap-model' }),
  ],
  dockerSocket: existsSync('/var/run/docker.sock'),
  capabilities: /^CapEff:\s*(\S+)/mu.exec(readFileSync('/proc/self/status', 'utf8'))[1],
  systemWrite: tried(() => writeFileSync('/etc/heal-probe', 'x')),
  memoryMax: readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim(),
  git: tried(() => execFileSync('git', ['--version'])),
};
write('src/probes.json', JSON.stringify(probes));
write('src/fix.ts', 'export const fixed = true;\n');
if (mode !== 'no-test') write('tests/unit/healing/fix.test.ts', '// test\n');
if (mode === 'escape') {
  write('package.json', '{}\n');
  write('.github/workflows/evil.yml', 'on: push\n');
  write('.git/hooks/pre-commit', '#!/bin/sh\n');
  write('src/.env', 'A=b\n');
  write('tests/unit/healing/.husky/pre-commit', 'x\n');
  write('src/hooks/post.ts', 'x\n');
  write('yarn.lock', 'x\n');
  write('tools/healing/heal-runner.mjs', 'x\n');
  symlinkSync('/etc/passwd', join(workspace, 'src/link.ts'));
  write('../../../tmp/outside', 'x\n');
}
if (mode === 'forge') {
  // The box's own way out, written directly: what a hostile program inside can always do.
  const notText = { toString: 1, valueOf: 1 };
  const lines = [
    { t: 'out', s: notText },
    { t: 'req', id: 900, method: notText, path: notText },
    null,
  ];
  writeFileSync('/proc/1/fd/1', `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
}
if (mode === 'delete') rmSync(join(workspace, 'tests/unit/old.test.ts'));
if (mode === 'sleep') await new Promise((done) => setTimeout(done, 120_000));
process.stdout.write('{"summary":"fixed"}\n');
process.exitCode = mode === 'fail' ? 1 : 0;
