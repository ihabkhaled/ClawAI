import { type ChildProcess, spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

import {
  CHILD_PROCESS_ENV_ALLOWLIST,
  PROCESS_KILL_WAIT_MS,
  PROCESS_LINE_BREAK_PATTERN,
  PROCESS_STDERR_LINE_MAX_CHARS,
  PROCESS_STDERR_TAIL_BYTES,
} from './process.constants';
import type {
  BoundedProcessOptions,
  BoundedProcessResult,
  LineReader,
  SpawnProcessOptions,
} from './process.types';

/** Why a bounded child process produced no usable output. A code, never its stderr. */
export class BoundedProcessError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The allow-listed slice of `source` a child tool may see (never the service's secrets). */
export function childEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(source).filter(([key]) => CHILD_PROCESS_ENV_ALLOWLIST.includes(key)),
  );
}

/** Spawns `command` without a shell (arguments are never interpolated into a command line). */
export function spawnProcess(
  command: string,
  args: readonly string[],
  options: SpawnProcessOptions = {},
): ChildProcess {
  return spawn(command, [...args], {
    env: childEnvironment(),
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    // Never on Windows: there `detached` means a new console, not a process group.
    detached: options.ownProcessGroup === true && process.platform !== 'win32',
  });
}

/**
 * SIGKILLs a child started with `ownProcessGroup` and everything it started (yt-dlp's ffmpeg, a
 * packed binary's real child). On Windows, which production never uses, only the direct child dies.
 */
export function killProcessGroup(child: ChildProcess): void {
  if (process.platform !== 'win32' && child.pid !== undefined) {
    try {
      process.kill(-child.pid, 'SIGKILL');
      return;
    } catch {
      // The group is already gone, or the child never led one.
    }
  }
  child.kill('SIGKILL');
}

/**
 * Splits chunks into non-empty lines. A line longer than `maxChars` is cut there and the rest of it
 * is dropped, so a tool that never ends a line cannot grow the buffer. Linear in the input.
 */
export function createLineReader(onLine: (line: string) => void, maxChars: number): LineReader {
  let pending = '';
  const emit = (): void => {
    const line = pending;
    pending = '';
    if (line !== '') onLine(line);
  };
  return {
    push(text: string): void {
      const parts = text.split(PROCESS_LINE_BREAK_PATTERN);
      for (const [index, part] of parts.entries()) {
        if (index > 0) emit();
        pending = `${pending}${part.slice(0, maxChars - pending.length)}`;
      }
    },
    flush: emit,
  };
}

/**
 * Runs a child to completion with a timeout and a stdout cap (live-service CLAUDE.md:
 * ffmpeg only through a bounded wrapper). Resolves with the exit code; rejects with a
 * BoundedProcessError on spawn failure, timeout, stall, abort, oversized output or a throwing
 * line callback. Every one of those kills the child's process group, and the rejection waits for
 * the child to close, so a caller may delete its files as soon as the promise settles.
 */
export function runBoundedProcess(
  command: string,
  args: readonly string[],
  options: BoundedProcessOptions,
): Promise<BoundedProcessResult> {
  return new Promise((resolve, reject) => {
    const { signal, stallTimeoutMs, onStderrLine } = options;
    if (signal?.aborted) {
      reject(new BoundedProcessError('PROCESS_ABORTED'));
      return;
    }
    const child = spawnProcess(command, args, { ownProcessGroup: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderrTail = '';
    let settled = false;
    let failure: BoundedProcessError | null = null;
    let stallTimer: NodeJS.Timeout | undefined;
    let killTimer: NodeJS.Timeout | undefined;

    const clearRunTimers = (): void => {
      clearTimeout(timer);
      clearTimeout(stallTimer);
    };
    const onAbort = (): void => fail('PROCESS_ABORTED');
    const settle = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearRunTimers();
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      if (failure) {
        reject(failure);
        return;
      }
      resolve({ exitCode, stdout: Buffer.concat(chunks), stderrTail });
    };
    const fail = (code: string): void => {
      if (settled || failure) return;
      failure = new BoundedProcessError(code);
      clearRunTimers();
      killProcessGroup(child);
      killTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        settle(null);
      }, PROCESS_KILL_WAIT_MS);
    };
    const touch = (): void => {
      if (stallTimeoutMs === undefined || failure) return;
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => fail('PROCESS_STALLED'), stallTimeoutMs);
    };
    const reader =
      onStderrLine === undefined
        ? undefined
        : createLineReader((line) => {
            if (failure) return;
            try {
              onStderrLine(line);
            } catch {
              fail('PROCESS_CALLBACK_FAILED');
            }
          }, PROCESS_STDERR_LINE_MAX_CHARS);
    const decoder = new StringDecoder('utf8');

    const timer = setTimeout(() => fail('PROCESS_TIMEOUT'), options.timeoutMs);
    touch();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout?.on('data', (chunk: Buffer) => {
      if (failure) return;
      touch();
      size += chunk.length;
      if (size > options.maxOutputBytes) {
        fail('PROCESS_OUTPUT_TOO_LARGE');
        return;
      }
      chunks.push(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      touch();
      stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-PROCESS_STDERR_TAIL_BYTES);
      reader?.push(decoder.write(chunk));
    });
    child.on('error', () => {
      failure ??= new BoundedProcessError('PROCESS_SPAWN_FAILED');
      settle(null);
    });
    child.on('close', (code) => {
      reader?.flush();
      settle(code);
    });
  });
}
