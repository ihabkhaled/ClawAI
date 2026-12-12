// Runs one command inside a queue slot: waits for the slot, spawns the command
// with stdio passed through, forwards its exit code, and gives the slot back on
// every way out (normal exit, failure, SIGINT, SIGTERM, uncaught exception).
import { spawn, spawnSync } from 'node:child_process';

import { createQueue, QueueWaitCapError } from './queue-core.mjs';
import {
  EXIT_WAIT_CAP,
  QUEUE_POLL_MS,
  QUEUE_WAIT_CAP_MS,
  envMs,
  formatDuration,
} from './queue-fs.mjs';
import { npmInvocation } from '../../lib/npm.mjs';

export const HEARTBEAT_MS = 10_000;
export const MAX_OLD_SPACE = '--max-old-space-size=8192';
export const JOB_THREADS = '5';
export const SIGNAL_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

/**
 * Per-job resource hints. Only hints: vitest and jest read their own settings;
 * CLAW_JOB_THREADS is for wrappers that want a worker count (for example
 * `--maxWorkers=$CLAW_JOB_THREADS`). Anything the caller already set wins.
 */
export function jobEnv(baseEnv, slot) {
  const env = { ...baseEnv };
  if (!/--max-old-space-size\b/.test(env.NODE_OPTIONS ?? '')) {
    env.NODE_OPTIONS = [env.NODE_OPTIONS, MAX_OLD_SPACE].filter(Boolean).join(' ');
  }
  if (!env.CLAW_JOB_THREADS) env.CLAW_JOB_THREADS = JOB_THREADS;
  env.CLAW_SLICE_QUEUE_SLOT = String(slot);
  return env;
}

function quoteForCmd(arg) {
  return /^[\w./:=@%+-]+$/.test(arg) ? arg : `"${arg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** The single command line for the Windows shell fallback (`npx`, `pnpm`, any .cmd shim). */
export function shellCommandLine(command, args) {
  return [command, ...args].map(quoteForCmd).join(' ');
}

/** How to spawn `command args` without a shell where possible. */
export function resolveInvocation(command, args) {
  if (command === 'npm') return npmInvocation(args);
  return [command, args, {}];
}

function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // already gone
    }
  }
}

/**
 * Spawn with inherited stdio. On Windows a command that is a .cmd shim (npx,
 * pnpm) cannot be spawned directly; it is retried once through the shell as one
 * pre-quoted command line. Resolves {code, signal} or {error}.
 */
function spawnChild(command, args, options) {
  const [bin, binArgs, extra] = resolveInvocation(command, args);
  const { onChild, ...spawnOptions } = options;
  return new Promise((resolve) => {
    const attempt = (file, fileArgs, spawnExtra, canFallBack) => {
      let child;
      const retry = (error) => {
        if (
          canFallBack &&
          process.platform === 'win32' &&
          (error.code === 'ENOENT' || error.code === 'EINVAL')
        ) {
          attempt(shellCommandLine(command, args), [], { shell: true }, false);
          return true;
        }
        return false;
      };
      try {
        child = spawn(file, fileArgs, { ...spawnOptions, ...spawnExtra, stdio: 'inherit' });
      } catch (error) {
        if (!retry(error)) resolve({ error });
        return;
      }
      let superseded = false;
      child.on('error', (error) => {
        superseded = retry(error);
        if (!superseded) resolve({ error });
      });
      child.on('close', (code, signal) => {
        if (!superseded) resolve({ code, signal });
      });
      if (child.pid) onChild?.(child);
    };
    attempt(bin, binArgs, extra, true);
  });
}

/**
 * Wait for a slot, run the command, release. Resolves to the process exit code.
 * `exitFn` is what a signal handler calls after cleanup (process.exit in the CLI).
 */
export async function runQueued(command, args, options = {}) {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const log = options.log ?? ((line) => process.stderr.write(`${line}\n`));
  const exitFn = options.exitFn ?? ((code) => process.exit(code));
  const queue = options.queue ?? createQueue({ env });
  const pollMs = envMs(env, 'CLAW_SLICE_POLL_MS', QUEUE_POLL_MS, {
    min: 20,
    max: QUEUE_POLL_MS * 5,
  });
  const waitCapMs = envMs(env, 'CLAW_SLICE_WAIT_CAP_MS', QUEUE_WAIT_CAP_MS, {
    max: QUEUE_WAIT_CAP_MS,
  });
  const label = options.label ?? [command, ...args].join(' ').slice(0, 120);

  const held = { ticket: null, handle: null, child: null, beat: null, done: false };

  function cleanup() {
    if (held.beat) clearInterval(held.beat);
    held.beat = null;
    if (held.ticket) {
      // The ticket file name is unique; unlinking is idempotent.
      queue.dropTicket?.(held.ticket);
    }
    held.handle?.release();
  }

  const fail = (code) => {
    if (held.done) return;
    held.done = true;
    killTree(held.child);
    cleanup();
    exitFn(code);
  };
  const signalHandlers = Object.keys(SIGNAL_CODES).map((signal) => {
    const handler = () => fail(SIGNAL_CODES[signal]);
    process.on(signal, handler);
    return [signal, handler];
  });
  const onUncaught = (error) => {
    log(`slice:queue: uncaught ${error?.stack ?? error}`);
    fail(1);
  };
  const onExit = () => {
    killTree(held.child);
    cleanup();
  };
  process.on('uncaughtException', onUncaught);
  process.on('exit', onExit);

  let lastReport = -Infinity;
  try {
    held.handle = await queue.acquire(
      { label, cwd },
      {
        waitCapMs,
        pollMs,
        onTicket: (ticket) => {
          held.ticket = ticket;
        },
        onWait: (position, waitedMs) => {
          if (waitedMs - lastReport < 30_000 && lastReport !== -Infinity) return;
          lastReport = waitedMs;
          log(
            `slice:queue: waiting for a free slot (${position - 1} ahead, waited ${formatDuration(waitedMs)}, ${queue.slots} slots)`,
          );
        },
      },
    );
    held.ticket = null;
    if (lastReport !== -Infinity) log(`slice:queue: got slot ${held.handle.slot}`);
    held.beat = setInterval(() => held.handle.heartbeat(), options.heartbeatMs ?? HEARTBEAT_MS);

    const result = await spawnChild(command, args, {
      cwd,
      env: jobEnv(env, held.handle.slot),
      onChild: (child) => {
        held.child = child;
        if (child.pid) held.handle.setChild(child.pid);
      },
    });
    if (result.error) {
      log(`slice:queue: could not start "${command}": ${result.error.message}`);
      return 127;
    }
    if (result.signal) return SIGNAL_CODES[result.signal] ?? 128 + 15;
    return result.code ?? 1;
  } catch (error) {
    if (error instanceof QueueWaitCapError) {
      log(
        `slice:queue: ${error.message}. All ${queue.slots} slots stayed busy; run "npm run slice:queue -- --status" to see who holds them.`,
      );
      return EXIT_WAIT_CAP;
    }
    throw error;
  } finally {
    held.done = true;
    cleanup();
    for (const [signal, handler] of signalHandlers) process.off(signal, handler);
    process.off('uncaughtException', onUncaught);
    process.off('exit', onExit);
  }
}
