import type { FileErrorCode } from '@claw/shared-types';

import { runInWorker } from '../../../common/utilities/run-in-worker.utility';
import { PROJECT_REASON_ERROR_CODE } from '../constants/project-reason.constants';
import { ProjectReason } from '../enums/project.enum';
import type { ProjectRequest, ProjectResult } from '../types/project.types';

function failed(reason: ProjectReason): ProjectResult {
  const errorCode = Reflect.get(PROJECT_REASON_ERROR_CODE, reason) as FileErrorCode;
  return { ok: false, reason, errorCode, params: {}, issues: [] };
}

/** Checks and packs in a worker thread, so hostile input cannot block or take down the service. */
export async function runProjectBuild(
  request: ProjectRequest,
  signal?: AbortSignal,
  workerUrl: URL = new URL('../worker/project.worker.js', import.meta.url),
): Promise<ProjectResult> {
  const outcome = await runInWorker<ProjectResult>(workerUrl, request, {
    timeoutMs: request.limits.verifyTimeoutMs,
    memoryMb: request.limits.verifyMemoryMb,
    signal,
  });
  return outcome.state === 'done'
    ? outcome.result
    : failed(outcome.state === 'stopped' ? ProjectReason.TIMEOUT : ProjectReason.CRASHED);
}
