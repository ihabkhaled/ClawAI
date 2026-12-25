// Docker, and nothing else: one throwaway container per step, with no network, no host mount, no secret, a
// normal user and hard limits. The code goes in as a tar stream and comes out as one.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createBroker, REQUEST_MAX_BYTES } from './heal-broker.mjs';

const BOX = fileURLToPath(new URL('heal-box.mjs', import.meta.url));
// invariant(security): no program tree inside may grow past this
const MAX_PIDS = '512';
// invariant(security): the most the runner reads back from a container it does not trust
const TAR_MAX_BYTES = 400_000_000;
const OUTPUT_MAX = 200_000;

export function createArguments({ name, image, memoryMb, cpus }) {
  return [
    ...['create', '--interactive', '--name', name, '--pull', 'never'],
    ...['--network', 'none'],
    ...['--user', 'node', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'],
    ...['--memory', `${memoryMb}m`, '--memory-swap', `${memoryMb}m`],
    ...['--cpus', String(cpus), '--pids-limit', MAX_PIDS, '--log-driver', 'none'],
    image,
    ...['node', '/heal-box.mjs'],
  ];
}

/** Runs `docker` to its end; `input` is a Buffer for stdin. */
export function docker(args, input) {
  return new Promise((done, fail) => {
    const child = spawn('docker', args, { windowsHide: true });
    const out = [];
    let size = 0;
    let error = '';
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > TAR_MAX_BYTES) child.kill();
      else out.push(chunk);
    });
    child.stderr.on('data', (chunk) => (error = `${error}${chunk}`.slice(-2000)));
    child.on('error', () => fail(new Error('docker could not be started')));
    child.on('close', (code) => {
      if (code === 0 && size <= TAR_MAX_BYTES) done(Buffer.concat(out));
      else fail(new Error(`docker ${args[0]} failed: ${error.trim() || 'output too large'}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Feeds the job in, serves the container's requests and returns its output and exit code. */
function attach(name, job, broker) {
  return new Promise((done) => {
    const child = spawn('docker', ['start', '--attach', '--interactive', name], {
      windowsHide: true,
    });
    const reply = (message) => {
      if (!child.stdin.destroyed) child.stdin.write(`${JSON.stringify(message)}\n`);
    };
    let output = '';
    let pending = '';
    const keep = (text) => (output = `${output}${text}`.slice(-OUTPUT_MAX));
    const read = (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return keep(line);
      }
      if (message?.t === 'out') return keep(typeof message.s === 'string' ? message.s : '');
      if (message?.t === 'req' && broker !== null) void broker.handle(message, reply);
      return null;
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = `${pending}${chunk}`.split('\n');
      pending = lines.pop();
      if (pending.length > REQUEST_MAX_BYTES) pending = '';
      lines.forEach(read);
    });
    child.stderr.on('data', (chunk) => keep(String(chunk)));
    child.stdin.on('error', () => {});
    child.on('error', () => done({ code: null, output }));
    child.on('close', (code) => done({ code, output }));
    reply(job);
  });
}

/**
 * One step in a fresh container. `source` is a tar holding `input/`. `brokered` is the settings of the only way
 * out, or null for none. `signal` kills the container. Returns the exit code, the output and, when asked, the
 * container's work folder as a tar.
 */
export async function runInBox({ source, job, limits, image, brokered, signal, collect }) {
  const name = `claw-heal-${randomBytes(8).toString('hex')}`;
  const stopped = new AbortController();
  const broker = brokered === null ? null : createBroker(brokered, stopped.signal);
  const kill = () => void docker(['kill', name]).catch(() => {});
  await docker(createArguments({ name, image, ...limits }));
  try {
    await docker(['cp', BOX, `${name}:/heal-box.mjs`]);
    if (job.script !== undefined) await docker(['cp', job.script, `${name}:/heal-script.mjs`]);
    await docker(['cp', '-', `${name}:/`], source);
    signal?.addEventListener('abort', kill, { once: true });
    const deadline = setTimeout(kill, job.maxSeconds * 1000);
    const run = signal?.aborted
      ? { code: null, output: 'stopped before the start' }
      : await attach(name, job, broker);
    clearTimeout(deadline);
    // A container killed before it made its work folder has nothing to hand back.
    const tar = collect
      ? await docker(['cp', `${name}:/home/node/work`, '-']).catch(() => null)
      : null;
    return {
      ...run,
      tar,
      refused: broker?.state.refused ?? [],
      modelCalls: broker?.state.modelCalls ?? 0,
    };
  } finally {
    stopped.abort();
    signal?.removeEventListener('abort', kill);
    await docker(['rm', '--force', '--volumes', name]).catch(() => {});
  }
}

/** Containers of a runner that died are stopped but still there, with a copy of the code in each. */
async function removeLeftovers() {
  const stopped = ['created', 'exited', 'dead'].flatMap((status) => [
    '--filter',
    `status=${status}`,
  ]);
  const found = await docker([
    'ps',
    '--all',
    '--quiet',
    '--filter',
    'name=^claw-heal-',
    ...stopped,
  ]);
  const ids = found.toString('utf8').split(/\s+/u).filter(Boolean);
  if (ids.length > 0) await docker(['rm', '--force', '--volumes', ...ids]);
}

/** Throws unless Docker answers and the image is already there. Nothing is ever pulled during a run. */
export async function prepareBoxes(image) {
  await docker(['image', 'inspect', '--format', '{{.Id}}', image]);
  await removeLeftovers();
}
