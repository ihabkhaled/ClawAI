import { type FileErrorCode, type FileErrorParams } from '@claw/shared-types';

/** The job ran past its time limit. The work may still finish later; its result is discarded. */
export class JobTimeoutError extends Error {
  constructor(limitMs: number) {
    super(`File job exceeded ${String(limitMs)} ms`);
    this.name = 'JobTimeoutError';
  }
}

/** The output did not pass the verification hook. */
export class FileVerificationError extends Error {
  constructor(
    readonly code: FileErrorCode,
    readonly params: FileErrorParams = {},
  ) {
    super(`File verification failed: ${code}`);
    this.name = 'FileVerificationError';
  }
}

/** `signal` aborts at the limit, so a child process or a model call of the job stops too. */
export async function withJobTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  limitMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      // First, so the timeout is the reported reason and not the abort it causes.
      reject(new JobTimeoutError(limitMs));
      controller.abort();
    }, limitMs);
  });
  try {
    return await Promise.race([work(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}
