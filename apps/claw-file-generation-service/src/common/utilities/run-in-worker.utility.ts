import { Worker } from 'node:worker_threads';

import { type WorkerOutcome, type WorkerRunOptions } from '../types/worker-run.type';

/**
 * Runs one job in a worker thread with its own heap cap and an empty environment, stopped on timeout
 * or abort, so a hostile input can neither block nor take down the service. The worker posts one
 * message: its result.
 */
export function runInWorker<TResult>(
  workerUrl: URL,
  workerData: unknown,
  { timeoutMs, memoryMb, signal }: WorkerRunOptions,
): Promise<WorkerOutcome<TResult>> {
  if (signal?.aborted === true) {
    return Promise.resolve({ state: 'stopped' });
  }
  return new Promise((resolve) => {
    const worker = new Worker(workerUrl, {
      workerData,
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
      env: {},
    });
    const finish = (outcome: WorkerOutcome<TResult>): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      void worker.terminate();
      resolve(outcome);
    };
    const stop = (): void => finish({ state: 'stopped' });
    const crash = (): void => finish({ state: 'crashed' });
    const timer = setTimeout(stop, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    worker.once('message', (result: TResult) => finish({ state: 'done', result }));
    worker.once('error', crash);
    worker.once('exit', crash);
  });
}
