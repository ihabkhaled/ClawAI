import { type ChildProcess, spawn } from 'node:child_process';

import { JOB_CHILD_ENV_FLAG } from '../constants/worker.constants';
import {
  DEFAULT_STDERR_BYTES,
  DEFAULT_STDOUT_BYTES,
  MS_PER_SECOND,
  TOOL_CPU_FACTOR,
  TOOL_ENV_ALLOWLIST,
  TOOL_LOCALE,
  TOOL_MAX_OPEN_FILES,
  TOOL_OPENMP_THREADS,
} from '../constants/process.constants';
import { ToolStatus } from '../enums/tool-status.enum';
import type { ToolRequest, ToolResult } from '../types/process.types';
import { killTree } from './kill-tree.utility';

/** The environment of a tool or a job process: an allow-list plus its own scratch directory. */
export function toolEnvironment(
  scratchDir: string,
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const inherited = Object.entries(source).filter(([key]) => TOOL_ENV_ALLOWLIST.includes(key));
  return {
    ...Object.fromEntries(inherited),
    HOME: scratchDir,
    TMPDIR: scratchDir,
    TEMP: scratchDir,
    TMP: scratchDir,
    LANG: TOOL_LOCALE,
    OMP_THREAD_LIMIT: TOOL_OPENMP_THREADS,
  };
}

/** Wraps the command in `prlimit` on Linux so memory, CPU and file size are capped by the kernel. */
export function limitedCommand(
  request: ToolRequest,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform !== 'linux') {
    return { command: request.command, args: [...request.args] };
  }
  const cpuSeconds = Math.ceil(request.timeoutMs / MS_PER_SECOND) * TOOL_CPU_FACTOR;
  const limits = [
    '--core=0',
    `--nofile=${String(TOOL_MAX_OPEN_FILES)}`,
    `--cpu=${String(cpuSeconds)}`,
  ];
  if (request.maxMemoryBytes !== undefined) {
    limits.push(`--data=${String(request.maxMemoryBytes)}`);
  }
  if (request.maxFileBytes !== undefined) {
    limits.push(`--fsize=${String(request.maxFileBytes)}`);
  }
  return { command: 'prlimit', args: [...limits, '--', request.command, ...request.args] };
}

function start(request: ToolRequest, ownGroup: boolean): ChildProcess {
  const { command, args } = limitedCommand(request);
  return spawn(command, args, {
    cwd: request.cwd,
    env: toolEnvironment(request.cwd),
    shell: false,
    // Its own process group, unless the whole job already is one (see JOB_CHILD_ENV_FLAG).
    detached: ownGroup && process.platform !== 'win32',
    stdio: [request.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

function collect(child: ChildProcess, request: ToolRequest): Promise<ToolResult> {
  const maxStdout = request.maxStdoutBytes ?? DEFAULT_STDOUT_BYTES;
  const maxStderr = request.maxStderrBytes ?? DEFAULT_STDERR_BYTES;
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let stderr = '';
    let stopped: ToolStatus | null = null;
    const stop = (status: ToolStatus): void => {
      stopped ??= status;
      if (child.pid !== undefined) {
        killTree(child.pid);
      }
    };
    const timer = setTimeout(stop, request.timeoutMs, ToolStatus.TIMED_OUT);
    const onAbort = (): void => {
      stop(ToolStatus.ABORTED);
    };
    request.signal?.addEventListener('abort', onAbort, { once: true });
    const finish = (status: ToolStatus, exitCode: number | null): void => {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
      resolve({ status, exitCode, stdout: Buffer.concat(chunks), stderr });
    };
    child.stdout?.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxStdout) {
        stop(ToolStatus.OUTPUT_LIMIT);
        return;
      }
      chunks.push(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8').slice(0, Math.max(0, maxStderr - stderr.length));
    });
    // A tool that exits before it read everything closes the pipe; its exit code tells the story.
    child.stdin?.on('error', () => null);
    child.stdin?.end(request.stdin);
    child.once('error', (error: Error) => {
      stderr = error.message;
      finish(ToolStatus.SPAWN_FAILED, null);
    });
    child.once('close', (code: number | null) => {
      finish(stopped ?? (code === 0 ? ToolStatus.OK : ToolStatus.FAILED), code);
    });
  });
}

function notStarted(status: ToolStatus, stderr: string): ToolResult {
  return { status, exitCode: null, stdout: Buffer.alloc(0), stderr };
}

/**
 * Runs one bounded process. No shell, a stripped environment, wall-clock, stdout and (on Linux)
 * memory and file-size caps, and the whole process tree is killed. Never throws.
 */
export async function runProcess(request: ToolRequest): Promise<ToolResult> {
  if (request.signal?.aborted === true) {
    return notStarted(ToolStatus.ABORTED, '');
  }
  try {
    return await collect(start(request, !(JOB_CHILD_ENV_FLAG in process.env)), request);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'spawn failed';
    return notStarted(ToolStatus.SPAWN_FAILED, message);
  }
}
