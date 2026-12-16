import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createQueue, QueueWaitCapError, SLOT_STALE_MS } from '../slice/lib/queue-core.mjs';
import { pidAlive, resolveSlots } from '../slice/lib/queue-fs.mjs';
import { jobEnv, MAX_OLD_SPACE, shellCommandLine } from '../slice/lib/queue-run.mjs';
import { formatStatus, main as queueMain, parseQueueArgs } from '../slice/queue.mjs';

const QUEUE_CLI = fileURLToPath(new URL('../slice/queue.mjs', import.meta.url));
const RUN_LIB = pathToFileURL(
  fileURLToPath(new URL('../slice/lib/queue-run.mjs', import.meta.url)),
).href;

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'claw-slice-queue-test-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, what, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(25);
  }
}

/** A pid that certainly existed and is certainly gone. */
function deadPid() {
  const result = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], {
    encoding: 'utf8',
  });
  const pid = Number(result.stdout);
  assert.equal(pidAlive(pid), false);
  return pid;
}

/** The job every concurrency test runs: records overlap and start order, then holds its slot. */
function writeJobScript(root) {
  const file = join(root, 'job.mjs');
  writeFileSync(
    file,
    `import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [runDir, id, ms] = process.argv.slice(2);
mkdirSync(join(runDir, 'running'), { recursive: true });
writeFileSync(join(runDir, 'running', id), '');
appendFileSync(join(runDir, 'order.log'), id + '\\n');
appendFileSync(join(runDir, 'counts.log'), readdirSync(join(runDir, 'running')).length + '\\n');
setTimeout(() => { rmSync(join(runDir, 'running', id), { force: true }); }, Number(ms));
`,
  );
  return file;
}

function lines(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
}

function wrapper(env, command, extra = []) {
  const child = spawn(process.execPath, [QUEUE_CLI, ...extra, '--', ...command], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const done = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, done };
}

const slotFiles = (queueDir) =>
  existsSync(queueDir) ? readdirSync(queueDir).filter((name) => /^slot-\d+\.json$/.test(name)) : [];
const ticketFiles = (queueDir) => {
  const dir = join(queueDir, 'tickets');
  return existsSync(dir) ? readdirSync(dir) : [];
};

// ── configuration ────────────────────────────────────────────────────────

test('slots default to 4 and CLAW_SLICE_SLOTS accepts only 1..8', () => {
  assert.deepEqual(resolveSlots({}), { slots: 4, warning: null });
  assert.equal(resolveSlots({ CLAW_SLICE_SLOTS: '1' }).slots, 1);
  assert.equal(resolveSlots({ CLAW_SLICE_SLOTS: '8' }).slots, 8);
  for (const bad of ['0', '9', '2.5', 'many', '-1']) {
    const result = resolveSlots({ CLAW_SLICE_SLOTS: bad });
    assert.equal(result.slots, 4, bad);
    assert.match(result.warning, /CLAW_SLICE_SLOTS/);
  }
});

test('per-job env hints: heap size unless already set, thread hint, never overriding the caller', () => {
  const plain = jobEnv({}, 2);
  assert.equal(plain.NODE_OPTIONS, MAX_OLD_SPACE);
  assert.equal(plain.CLAW_JOB_THREADS, '5');
  assert.equal(plain.CLAW_SLICE_QUEUE_SLOT, '2');
  const appended = jobEnv({ NODE_OPTIONS: '--enable-source-maps' }, 1);
  assert.equal(appended.NODE_OPTIONS, `--enable-source-maps ${MAX_OLD_SPACE}`);
  const kept = jobEnv({ NODE_OPTIONS: '--max-old-space-size=2048', CLAW_JOB_THREADS: '2' }, 1);
  assert.equal(kept.NODE_OPTIONS, '--max-old-space-size=2048');
  assert.equal(kept.CLAW_JOB_THREADS, '2');
});

test('argument parsing: options, then everything after -- or the first word is the command', () => {
  assert.deepEqual(parseQueueArgs(['--', 'npm', 'test']).command, ['npm', 'test']);
  assert.deepEqual(parseQueueArgs(['npm', 'run', '--', 'x']).command, ['npm', 'run', '--', 'x']);
  const labelled = parseQueueArgs(['--label', 'unit', '--', 'node', '--status']);
  assert.equal(labelled.label, 'unit');
  assert.deepEqual(labelled.command, ['node', '--status']);
  assert.equal(parseQueueArgs(['--status', '--json']).json, true);
});

test('the Windows shell fallback quotes what needs quoting', () => {
  assert.equal(
    shellCommandLine('npx', ['vitest', 'run', 'a b.spec.ts']),
    'npx vitest run "a b.spec.ts"',
  );
});

test('main with no command prints usage and exits 1', async () => {
  const { dir, cleanup } = scratch();
  try {
    let err = '';
    const code = await queueMain([], {
      env: { CLAW_SLICE_QUEUE_DIR: dir },
      err: (t) => (err += t),
    });
    assert.equal(code, 1);
    assert.match(err, /no command given/);
  } finally {
    cleanup();
  }
});

// ── core, with injected clock and liveness ────────────────────────────────

test('core: a slot whose pid is dead is reclaimed and the queue hands it out again', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    mkdirSync(queueDir, { recursive: true });
    writeFileSync(
      join(queueDir, 'slot-1.json'),
      JSON.stringify({
        token: 'old',
        pid: deadPid(),
        startedAt: Date.now(),
        label: 'crashed',
        cwd: '',
      }),
    );
    const queue = createQueue({ dir: queueDir, slots: 1 });
    assert.equal(queue.snapshot().holders.length, 0, 'dead holder is not reported');
    const handle = await queue.acquire({ label: 'next' }, { pollMs: 10, waitCapMs: 1000 });
    assert.equal(handle.slot, 1);
    assert.equal(JSON.parse(readFileSync(join(queueDir, 'slot-1.json'), 'utf8')).label, 'next');
    handle.release();
    assert.deepEqual(slotFiles(queueDir), []);
  } finally {
    cleanup();
  }
});

test('core: a live pid with a stale heartbeat is reclaimed (pid reuse), a fresh one is not', () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    mkdirSync(queueDir, { recursive: true });
    const path = join(queueDir, 'slot-1.json');
    writeFileSync(
      path,
      JSON.stringify({ token: 't', pid: process.pid, startedAt: 1, label: 'me' }),
    );
    const queue = createQueue({ dir: queueDir, slots: 2 });
    assert.equal(queue.snapshot().holders.length, 1);
    const old = new Date(Date.now() - SLOT_STALE_MS - 60_000);
    utimesSync(path, old, old);
    assert.equal(queue.snapshot().holders.length, 0);
    assert.equal(existsSync(path), false);
  } finally {
    cleanup();
  }
});

test('core: a wrapper that died while its child still runs keeps the slot busy', () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    mkdirSync(queueDir, { recursive: true });
    writeFileSync(
      join(queueDir, 'slot-1.json'),
      JSON.stringify({ token: 't', pid: deadPid(), childPid: process.pid, startedAt: Date.now() }),
    );
    assert.equal(createQueue({ dir: queueDir, slots: 1 }).snapshot().holders.length, 1);
  } finally {
    cleanup();
  }
});

test('core: stale and dead tickets are dropped, live ones keep first-come order', () => {
  const { dir, cleanup } = scratch();
  try {
    const queue = createQueue({ dir: join(dir, 'q'), slots: 1 });
    const first = queue.takeTicket({ label: 'a' });
    const second = queue.takeTicket({ label: 'b' });
    writeFileSync(
      join(dir, 'q', 'tickets', '000000000000001-1-dead.json'),
      JSON.stringify({ pid: deadPid(), label: 'ghost' }),
    );
    const waiting = queue.readTickets().map((ticket) => ticket.name);
    assert.deepEqual(waiting, [first.name, second.name].sort());
    assert.equal(ticketFiles(join(dir, 'q')).length, 2, 'dead ticket file was removed');
  } finally {
    cleanup();
  }
});

test('core: giving up after the wait cap throws and leaves no ticket behind', async () => {
  const { dir, cleanup } = scratch();
  try {
    let clock = 1_000_000;
    const queue = createQueue({
      dir: join(dir, 'q'),
      slots: 1,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    const held = await queue.acquire({ label: 'holder' }, { pollMs: 1000, waitCapMs: 5000 });
    await assert.rejects(
      queue.acquire({ label: 'waiter' }, { pollMs: 1000, waitCapMs: 5000 }),
      (error) => error instanceof QueueWaitCapError && error.waitedMs >= 5000,
    );
    assert.deepEqual(ticketFiles(join(dir, 'q')), []);
    held.release();
  } finally {
    cleanup();
  }
});

test('core: the wait cap can never be raised above 45 minutes', async () => {
  const { dir, cleanup } = scratch();
  try {
    let clock = 1_000_000;
    const queue = createQueue({
      dir: join(dir, 'q'),
      slots: 1,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    // keep the holder fresh across the simulated 45 minutes so it is never reclaimed
    const held = await queue.acquire({ label: 'holder' }, { pollMs: 1000 });
    const heartbeat = setInterval(() => held.heartbeat(), 1);
    const started = clock;
    await assert.rejects(
      queue.acquire({ label: 'waiter' }, { pollMs: 60_000, waitCapMs: 99 * 3_600_000 }),
      QueueWaitCapError,
    );
    clearInterval(heartbeat);
    assert.ok(clock - started <= 45 * 60_000 + 60_000, `waited ${(clock - started) / 60_000} min`);
    held.release();
  } finally {
    cleanup();
  }
});

test('core: release is idempotent and never deletes a slot another process now owns', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const queue = createQueue({ dir: queueDir, slots: 1 });
    const handle = await queue.acquire({}, { pollMs: 10 });
    writeFileSync(
      join(queueDir, 'slot-1.json'),
      JSON.stringify({ token: 'someone-else', pid: process.pid, startedAt: 1 }),
    );
    handle.release();
    handle.release();
    assert.equal(existsSync(join(queueDir, 'slot-1.json')), true, 'foreign slot kept');
  } finally {
    cleanup();
  }
});

// ── real processes ────────────────────────────────────────────────────────

test('six jobs through four slots: never more than four at once, all of them run', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const runDir = join(dir, 'run');
    const job = writeJobScript(dir);
    const env = { CLAW_SLICE_QUEUE_DIR: queueDir, CLAW_SLICE_SLOTS: '4', CLAW_SLICE_POLL_MS: '40' };
    const runs = Array.from({ length: 6 }, (_, i) =>
      wrapper(env, [process.execPath, job, runDir, String(i), '500']),
    );
    const results = await Promise.all(runs.map((run) => run.done));
    assert.deepEqual(
      results.map((r) => r.code),
      [0, 0, 0, 0, 0, 0],
      results.map((r) => r.stderr).join('\n'),
    );
    const counts = lines(join(runDir, 'counts.log')).map(Number);
    assert.equal(counts.length, 6);
    assert.ok(Math.max(...counts) <= 4, `peak concurrency ${Math.max(...counts)} exceeded 4 slots`);
    assert.ok(Math.max(...counts) >= 2, 'jobs actually overlapped');
    assert.deepEqual(slotFiles(queueDir), [], 'every slot released');
    assert.deepEqual(ticketFiles(queueDir), [], 'every ticket gone');
  } finally {
    cleanup();
  }
});

test('waiting jobs start in the order they queued (FIFO)', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const runDir = join(dir, 'run');
    const job = writeJobScript(dir);
    const env = { CLAW_SLICE_QUEUE_DIR: queueDir, CLAW_SLICE_SLOTS: '1', CLAW_SLICE_POLL_MS: '30' };
    // The first job must still hold the slot while three more processes start and queue, on a busy machine too.
    const runs = [wrapper(env, [process.execPath, job, runDir, '0', '8000'])];
    await waitFor(() => slotFiles(queueDir).length === 1, 'the first job to hold the slot');
    for (let i = 1; i <= 3; i += 1) {
      runs.push(wrapper(env, [process.execPath, job, runDir, String(i), '120']));
      await waitFor(() => ticketFiles(queueDir).length === i, `ticket ${i}`);
    }
    const results = await Promise.all(runs.map((run) => run.done));
    assert.deepEqual(
      results.map((r) => r.code),
      [0, 0, 0, 0],
    );
    assert.deepEqual(lines(join(runDir, 'order.log')), ['0', '1', '2', '3']);
  } finally {
    cleanup();
  }
});

test('the command exit code is passed through and the slot is freed', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const run = wrapper({ CLAW_SLICE_QUEUE_DIR: queueDir }, [
      process.execPath,
      '-e',
      'process.exit(7)',
    ]);
    const result = await run.done;
    assert.equal(result.code, 7);
    assert.deepEqual(slotFiles(queueDir), []);
  } finally {
    cleanup();
  }
});

test('the job sees the resource hints and its slot number', async () => {
  const { dir, cleanup } = scratch();
  try {
    const env = { CLAW_SLICE_QUEUE_DIR: join(dir, 'q') };
    const run = wrapper(env, [
      process.execPath,
      '-e',
      'console.log(JSON.stringify([process.env.NODE_OPTIONS, process.env.CLAW_JOB_THREADS, process.env.CLAW_SLICE_QUEUE_SLOT]))',
    ]);
    const result = await run.done;
    const [options, threads, slot] = JSON.parse(result.stdout.trim());
    assert.match(options, /--max-old-space-size=/);
    assert.equal(threads, process.env.CLAW_JOB_THREADS ?? '5');
    assert.match(slot, /^[1-4]$/);
  } finally {
    cleanup();
  }
});

test('waiting past the cap exits 4 with a clear message and leaves no ticket', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const runDir = join(dir, 'run');
    const job = writeJobScript(dir);
    const base = {
      CLAW_SLICE_QUEUE_DIR: queueDir,
      CLAW_SLICE_SLOTS: '1',
      CLAW_SLICE_POLL_MS: '40',
    };
    const holder = wrapper(base, [process.execPath, job, runDir, 'h', '1500']);
    await waitFor(() => slotFiles(queueDir).length === 1, 'holder slot');
    const impatient = await wrapper({ ...base, CLAW_SLICE_WAIT_CAP_MS: '300' }, [
      process.execPath,
      job,
      runDir,
      'never',
      '1',
    ]).done;
    assert.equal(impatient.code, 4);
    assert.match(impatient.stderr, /gave up waiting for a free slot/);
    assert.deepEqual(ticketFiles(queueDir), []);
    assert.deepEqual(lines(join(runDir, 'order.log')), ['h'], 'the impatient job never ran');
    assert.equal((await holder.done).code, 0);
  } finally {
    cleanup();
  }
});

test('SIGTERM during a run releases the slot and stops the command', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    // process.emit exercises the real handler on every OS; a signal sent from outside cannot reach it on Windows.
    const runner = join(dir, 'sigrun.mjs');
    writeFileSync(
      runner,
      `import { runQueued } from ${JSON.stringify(RUN_LIB)};
setTimeout(() => process.emit('SIGTERM'), 700);
const code = await runQueued(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {});
process.exit(code);
`,
    );
    const child = spawn(process.execPath, [runner], {
      env: { ...process.env, CLAW_SLICE_QUEUE_DIR: queueDir, CLAW_SLICE_SLOTS: '1' },
      stdio: 'ignore',
      windowsHide: true,
    });
    const exited = new Promise((resolve) => child.on('close', (code) => resolve(code)));
    const slotPath = join(queueDir, 'slot-1.json');
    const childPid = await waitFor(() => {
      if (!existsSync(slotPath)) return 0;
      try {
        return JSON.parse(readFileSync(slotPath, 'utf8')).childPid;
      } catch {
        return 0;
      }
    }, 'the running command to be recorded in its slot');
    assert.equal(await exited, 143);
    assert.deepEqual(slotFiles(queueDir), [], 'slot released on SIGTERM');
    await waitFor(() => !pidAlive(childPid), 'the command to be stopped', 5000);
  } finally {
    cleanup();
  }
});

test('SIGTERM while still waiting drops the ticket', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const runDir = join(dir, 'run');
    const job = writeJobScript(dir);
    const base = {
      CLAW_SLICE_QUEUE_DIR: queueDir,
      CLAW_SLICE_SLOTS: '1',
      CLAW_SLICE_POLL_MS: '40',
    };
    const holder = wrapper(base, [process.execPath, job, runDir, 'h', '1200']);
    await waitFor(() => slotFiles(queueDir).length === 1, 'holder slot');
    const runner = join(dir, 'sigwait.mjs');
    writeFileSync(
      runner,
      `import { runQueued } from ${JSON.stringify(RUN_LIB)};
setTimeout(() => process.emit('SIGINT'), 400);
process.exit(await runQueued(process.execPath, ['-e', '0'], {}));
`,
    );
    const waiter = spawn(process.execPath, [runner], {
      env: { ...process.env, ...base },
      stdio: 'ignore',
      windowsHide: true,
    });
    const code = await new Promise((resolve) => waiter.on('close', resolve));
    assert.equal(code, 130);
    assert.deepEqual(ticketFiles(queueDir), []);
    await holder.done;
  } finally {
    cleanup();
  }
});

test(
  'a real SIGTERM sent from outside releases the slot (POSIX only; Windows cannot deliver it)',
  { skip: process.platform === 'win32' },
  async () => {
    const { dir, cleanup } = scratch();
    try {
      const queueDir = join(dir, 'q');
      const run = wrapper({ CLAW_SLICE_QUEUE_DIR: queueDir }, [
        process.execPath,
        '-e',
        'setTimeout(()=>{},60000)',
      ]);
      await waitFor(() => slotFiles(queueDir).length === 1, 'slot');
      run.child.kill('SIGTERM');
      assert.equal((await run.done).code, 143);
      assert.deepEqual(slotFiles(queueDir), []);
    } finally {
      cleanup();
    }
  },
);

test('a wrapper killed hard: the slot stays busy while its command runs, then is reclaimed', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const base = {
      CLAW_SLICE_QUEUE_DIR: queueDir,
      CLAW_SLICE_SLOTS: '1',
      CLAW_SLICE_POLL_MS: '40',
    };
    const run = wrapper(base, [process.execPath, '-e', 'setTimeout(()=>{},60000)']);
    const slotPath = join(queueDir, 'slot-1.json');
    const childPid = await waitFor(() => {
      try {
        return JSON.parse(readFileSync(slotPath, 'utf8')).childPid;
      } catch {
        return 0;
      }
    }, 'the command pid in the slot');
    run.child.kill('SIGKILL');
    await run.done;
    // Whether the command outlives its wrapper depends on the OS (Windows may take the tree down).
    // While it does outlive it, it must keep counting; once it is gone the slot must be reclaimable.
    const aliveBefore = pidAlive(childPid);
    const holders = createQueue({ dir: queueDir, slots: 1 }).snapshot().holders.length;
    if (aliveBefore && pidAlive(childPid))
      assert.equal(holders, 1, 'an orphaned command still counts');
    try {
      process.kill(childPid);
    } catch {
      // already gone
    }
    await waitFor(() => !pidAlive(childPid), 'the orphan to die', 5000);
    const next = await wrapper(base, [process.execPath, '-e', '0']).done;
    assert.equal(next.code, 0, next.stderr);
    assert.deepEqual(slotFiles(queueDir), []);
  } finally {
    cleanup();
  }
});

test('--status --json lists holders and waiters in order', async () => {
  const { dir, cleanup } = scratch();
  try {
    const queueDir = join(dir, 'q');
    const runDir = join(dir, 'run');
    const job = writeJobScript(dir);
    const base = {
      CLAW_SLICE_QUEUE_DIR: queueDir,
      CLAW_SLICE_SLOTS: '1',
      CLAW_SLICE_POLL_MS: '40',
    };
    const holder = wrapper(
      base,
      [process.execPath, job, runDir, 'h', '900'],
      ['--label', 'unit tests'],
    );
    await waitFor(() => slotFiles(queueDir).length === 1, 'holder');
    const waiter = wrapper(
      base,
      [process.execPath, job, runDir, 'w', '1'],
      ['--label', 'typecheck'],
    );
    await waitFor(() => ticketFiles(queueDir).length === 1, 'waiter ticket');
    const status = spawnSync(process.execPath, [QUEUE_CLI, '--status', '--json'], {
      env: { ...process.env, ...base },
      encoding: 'utf8',
    });
    const snap = JSON.parse(status.stdout);
    assert.equal(snap.slots, 1);
    assert.equal(snap.holders.length, 1);
    assert.equal(snap.holders[0].label, 'unit tests');
    assert.equal(snap.waiting.length, 1);
    assert.equal(snap.waiting[0].label, 'typecheck');
    const text = formatStatus(snap);
    assert.match(text, /1\/1 slots busy, 1 waiting/);
    assert.match(text, /unit tests/);
    await Promise.all([holder.done, waiter.done]);
  } finally {
    cleanup();
  }
});
