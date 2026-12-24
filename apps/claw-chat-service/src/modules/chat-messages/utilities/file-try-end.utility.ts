import { FileErrorCode } from '@claw/shared-types';
import { fileTryEndVerdict } from '@claw/shared-entitlements';

import { BusinessException } from '../../../common/errors';
import { currentFileJob } from '../../file-turn/utilities/file-job.utility';
import { isPaygRefusal } from './payg-refusal.utility';

/**
 * How a writing that threw ended, as auth-service reads it to decide whether the tokens of the try are given back
 * (ADR-319): a user's Stop and a refusal for lack of credit are not our fault; a model that could not answer, or
 * anything else that broke here, is.
 */
export function thrownTryEnd(error: unknown): string {
  if (
    currentFileJob()?.stopped() === true ||
    (error instanceof Error && error.name === 'AbortError')
  ) {
    return 'CANCELLED';
  }
  if (isPaygRefusal(error)) {
    return FileErrorCode.CREDIT;
  }
  return error instanceof BusinessException && error.code === 'FILE_GENERATION_CONTENT_FAILED'
    ? 'WRITER_FAILED'
    : 'INTERNAL_ERROR';
}

/** Whether a slot given back with this reason and code means the model tokens of the try are owed back. */
export function isOurFaultEnd(reason: string | null, code: string | undefined): boolean {
  return fileTryEndVerdict(code ?? reason);
}
