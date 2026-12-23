import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { type FileEngineId, FileErrorCode, type FileJobResult } from '@claw/shared-types';

import { BYTES_PER_KB, MEMORY_POLL_MS } from '../constants/job.constants';
import { JOB_CHILD_ENV_FLAG } from '../constants/worker.constants';
import { killTree } from '../process/kill-tree.utility';
import { toolEnvironment } from '../process/run-process.utility';
import type { JobExecutor, JobSpec } from '../types/job.types';

/** Resident memory of a process in bytes; 0 where /proc does not exist. */
function residentBytes(pid: number): number {
  try {
    const status = readFileSync(`/proc/${String(pid)}/status`, 'utf8');
    return Number(/^VmRSS:\s+(\d+) kB$/mu.exec(status)?.[1] ?? 0) * BYTES_PER_KB;
  } catch {
    return 0;
  }
}

function failed(errorCode: FileErrorCode): FileJobResult {
  return { ok: false, errorCode };
}

function executeInChild(
  entry: string,
  spec: JobSpec,
  workDir: string,
  signal: AbortSignal,
): Promise<FileJobResult> {
  return new Promise((resolve) => {
    const child = fork(entry, [], {
      cwd: workDir,
      env: { ...toolEnvironment(workDir), [JOB_CHILD_ENV_FLAG]: '1' },
      execArgv: [],
      // Leader of its own group: killing it takes every tool it started with it.
      detached: process.platform !== 'win32',
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let outcome: FileJobResult | null = null;
    const stop = (result: FileJobResult): void => {
      outcome ??= result;
      if (child.pid !== undefined && child.exitCode === null) {
        killTree(child.pid);
      }
    };
    const timer = setTimeout(stop, spec.limits.timeoutMs, failed(FileErrorCode.TIMEOUT));
    const memory = setInterval(() => {
      if (child.pid !== undefined && residentBytes(child.pid) > spec.limits.maxMemoryBytes) {
        stop({
          ok: false,
          errorCode: FileErrorCode.LIMIT_EXCEEDED,
          errorParams: { limit: 'memoryBytes', got: spec.limits.maxMemoryBytes },
        });
      }
    }, MEMORY_POLL_MS);
    const onAbort = (): void => {
      stop(failed(FileErrorCode.CONVERSION_FAILED));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const finish = (): void => {
      clearTimeout(timer);
      clearInterval(memory);
      signal.removeEventListener('abort', onAbort);
      resolve(outcome ?? failed(FileErrorCode.CONVERSION_FAILED));
    };
    // `stop` also sweeps anything the engine left running, before the result is used.
    child.once('message', (message) => {
      stop(message as FileJobResult);
    });
    child.once('error', () => {
      stop(failed(FileErrorCode.ENGINE_UNAVAILABLE));
      finish();
    });
    child.once('exit', finish);
    child.send({ spec, workDir }, (error) => {
      if (error) {
        stop(failed(FileErrorCode.ENGINE_UNAVAILABLE));
      }
    });
    if (signal.aborted) {
      onAbort();
    }
  });
}

/** One forked process per job: a crash, a busy loop or a memory bomb dies alone. */
export function childExecutor(entry: string, engineIds: readonly FileEngineId[]): JobExecutor {
  return {
    engineIds: () => engineIds,
    execute: (spec, workDir, signal) => executeInChild(entry, spec, workDir, signal),
  };
}
