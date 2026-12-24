// The only program started in the throwaway container. It has no network: requests of the agent leave as JSON
// lines on stdout, the runner on the other side checks them, and the answers come back on stdin.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

const WORK = '/home/node/work';
const DEPENDENCIES = '/opt/agent/node_modules';
// invariant(protocol): the address the agent is given; only this container can reach it
const PORT = 8080;

if (!existsSync('/.dockerenv')) {
  process.stderr.write('heal-box: refusing to run outside a container\n');
  process.exit(3);
}

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const waiting = new Map();
let next = 0;

createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    next += 1;
    waiting.set(next, response);
    send({
      t: 'req',
      id: next,
      method: request.method,
      path: request.url,
      headers: request.headers,
      body: Buffer.concat(chunks).toString('utf8'),
    });
  });
}).listen(PORT, '127.0.0.1');

function answer(message) {
  const response = waiting.get(message.id);
  if (response === undefined) return;
  if (message.t === 'head') response.writeHead(message.status, message.headers);
  if (message.t === 'data') response.write(Buffer.from(message.b64, 'base64'));
  if (message.t === 'end') {
    response.end();
    waiting.delete(message.id);
  }
}

function run(job, [command, ...args]) {
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd: WORK,
      env: {
        ...process.env,
        CLAW_TOKEN: 'held-by-the-runner',
        CLAW_BACKEND_URL: `http://127.0.0.1:${PORT}/api/v1`,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const forward = (chunk) => send({ t: 'out', s: chunk.toString('utf8') });
    child.stdout.on('data', forward);
    child.stderr.on('data', forward);
    child.on('error', (error) => {
      send({ t: 'out', s: error.message });
      done(1);
    });
    child.on('close', (code) => done(code ?? 1));
    child.stdin.on('error', () => {});
    child.stdin.end(job.input ?? '');
  });
}

async function work(job) {
  // Stops by itself even when the runner is gone.
  setTimeout(() => process.exit(124), job.maxSeconds * 1000).unref();
  cpSync('/input', WORK, { recursive: true, verbatimSymlinks: true });
  for (const [path, b64] of job.files ?? []) {
    mkdirSync(dirname(join(WORK, path)), { recursive: true });
    writeFileSync(join(WORK, path), Buffer.from(b64, 'base64'));
  }
  if (existsSync(DEPENDENCIES)) symlinkSync(DEPENDENCIES, join(WORK, 'node_modules'));
  let code = 0;
  for (const command of job.commands) {
    code = (await run(job, command)) || code;
  }
  process.exit(code);
}

const lines = createInterface({ input: process.stdin });
let started = false;
lines.on('line', (line) => {
  const message = JSON.parse(line);
  if (started) return answer(message);
  started = true;
  void work(message);
});
// The runner closed the pipe: nobody is supervising this any more.
lines.on('close', () => process.exit(125));
