import { FileErrorCode } from '@claw/shared-types';

import { runInWorker } from '../../../common/utilities/run-in-worker.utility';
import type { NicheRequest, NicheResult } from '../types/niche.types';

/** One build in a worker thread: a long or hostile spec cannot hold up the service. */
export async function runNicheBuild(
  request: NicheRequest,
  signal?: AbortSignal,
  workerUrl: URL = new URL('../worker/niche.worker.js', import.meta.url),
): Promise<NicheResult> {
  const outcome = await runInWorker<NicheResult>(workerUrl, request, {
    timeoutMs: request.values.buildTimeoutMs,
    memoryMb: request.values.buildMemoryMb,
    signal,
  });
  if (outcome.state === 'done') {
    return outcome.result;
  }
  return {
    ok: false,
    errorCode:
      outcome.state === 'stopped' ? FileErrorCode.TIMEOUT : FileErrorCode.CONVERSION_FAILED,
    errorParams: {},
  };
}
