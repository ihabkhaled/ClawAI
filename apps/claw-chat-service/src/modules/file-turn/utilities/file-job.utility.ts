import { AsyncLocalStorage } from 'node:async_hooks';

import { FileWorkFoundError } from '../../../common/errors';
import type { StreamCancellationService } from '../../chat-messages/services/stream-cancellation.service';
import type { OllamaStop } from '../../chat-messages/types/ollama-stop.types';
import { openCallStop } from '../../chat-messages/utilities/ollama-stop.utility';
import { FILE_WORK_LOOK_MAX_MS } from '../constants/file-turn.constants';
import { FileStepName } from '../enums/file-step-name.enum';
import type { FileJob, FileStepSink } from '../types/file-job.types';

const jobs = new AsyncLocalStorage<FileJob>();

/**
 * The Stop and the time limit of one turn's file work. The thread's Stop key is taken at `start`: a
 * turn that turns out to be ordinary chat leaves it, and a Stop carried over from research, to the
 * answer that follows.
 */
export function openFileJob(
  cancellation: StreamCancellationService | undefined,
  threadId: string,
  maxWaitMs: number,
  /** Where the steps of the work are told, for the progress panel. */
  onStep?: FileStepSink,
): FileJob {
  const controller = new AbortController();
  let stop: OllamaStop | undefined;
  let deadline: number | undefined;
  let current: FileStepName | undefined;
  const abort = (): void => controller.abort();
  const step = (name: FileStepName): void => {
    if (name === current) {
      return;
    }
    if (current !== undefined) {
      onStep?.(current, 'completed');
    }
    current = name;
    onStep?.(name, 'active');
  };
  return {
    signal: controller.signal,
    msLeft: () => (deadline === undefined ? maxWaitMs : Math.max(0, deadline - Date.now())),
    stopped: () => controller.signal.aborted,
    step,
    start: () => {
      deadline ??= Date.now() + maxWaitMs;
      step(FileStepName.READING);
      if (stop !== undefined || cancellation === undefined || threadId === '') {
        return;
      }
      stop = openCallStop(cancellation, threadId, undefined, true);
      if (stop.signal.aborted) {
        abort();
      } else {
        stop.signal.addEventListener('abort', abort, { once: true });
      }
    },
    close: () => {
      stop?.signal.removeEventListener('abort', abort);
      stop?.close();
      // After a Stop the reply of the Stop closes the panel; a step marked done would say the work was.
      if (current !== undefined && !controller.signal.aborted) {
        onStep?.(current, 'completed');
      }
    },
  };
}

/** Runs the work, and every service call it makes, under the job's Stop and time limit. */
export function runFileJob<T>(job: FileJob, work: () => T): T {
  return jobs.run(job, work);
}

export function currentFileJob(): FileJob | undefined {
  return jobs.getStore();
}

/**
 * Called where a turn is known to be file work, before anything is made, fetched or changed. On a
 * surface that only asks whether a send is file work, the look ends here.
 */
export function startFileWork(): void {
  currentFileJob()?.start();
}

/** A job that ends the work where it would start. What a look still opens fits in the send's own request. */
export function fileWorkProbe(): FileJob {
  const deadline = Date.now() + FILE_WORK_LOOK_MAX_MS;
  return {
    signal: new AbortController().signal,
    msLeft: () => Math.max(0, deadline - Date.now()),
    stopped: () => false,
    start: () => {
      throw new FileWorkFoundError();
    },
    step: () => {},
    close: () => {},
  };
}

/** The wait and the Stop of one call to another service, inside what the turn has left. */
export function fileCallLimits(timeoutMs: number): { timeoutMs: number; signal?: AbortSignal } {
  const job = currentFileJob();
  return job === undefined
    ? { timeoutMs }
    : { timeoutMs: Math.max(1, Math.min(timeoutMs, job.msLeft())), signal: job.signal };
}
