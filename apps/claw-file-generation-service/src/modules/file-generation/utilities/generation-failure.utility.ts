import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { VisualError } from '../../visuals';
import {
  FILE_ERROR_MESSAGES,
  GENERATION_FAILURES,
  overLimitMessage,
} from '../constants/generation-failure.constants';
import { FileJobError } from '../errors/file-job.error';
import { FileRenderError } from '../errors/file-render.error';
import { type GenerationFailure } from '../types/file-render-job.types';
import { FileVerificationError, JobTimeoutError } from './job-timeout.utility';

function expected(code: FileErrorCode, params?: FileErrorParams): GenerationFailure {
  const { limit, got } = params ?? {};
  const message =
    code === FileErrorCode.LIMIT_EXCEEDED && limit !== undefined && got !== undefined
      ? overLimitMessage(got, limit)
      : (FILE_ERROR_MESSAGES.get(code) ?? GENERATION_FAILURES.CONVERSION_FAILURE.message);
  return { code, message, ...(params === undefined ? {} : { params }) };
}

/** What the security scan of the save step said, or null for any other failed save. */
function scanVerdict(status: unknown, body: unknown): GenerationFailure | null {
  const reasons: unknown = Reflect.get(Object(body), 'reasonCodes');
  if (!Array.isArray(reasons)) {
    return null;
  }
  return status === HttpStatus.SERVICE_UNAVAILABLE
    ? expected(FileErrorCode.SCANNER_UNAVAILABLE)
    : expected(FileErrorCode.SCAN_REFUSED, { reason: reasons.join(',') });
}

/**
 * The stage and reason of a failed generation (ADR-312). Only the storage step talks HTTP, so an
 * HTTP error is a save that failed; anything else failed while the file was being built.
 */
export function describeGenerationFailure(error: unknown): GenerationFailure {
  if (error instanceof JobTimeoutError) {
    return GENERATION_FAILURES.TIMEOUT;
  }
  if (error instanceof FileVerificationError) {
    return expected(error.code, error.params);
  }
  if (error instanceof FileJobError) {
    const failure = expected(error.code, error.params);
    return error.info === undefined ? failure : { ...failure, info: error.info };
  }
  if (error instanceof VisualError) {
    return expected(error.code, { ...error.params, reason: error.check });
  }
  if (error instanceof BusinessException && error.code === 'UNSUPPORTED_FILE_FORMAT') {
    return expected(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (error instanceof FileRenderError) {
    const { code: refusal, message, params } = error;
    return { code: refusal, message, ...(params === undefined ? {} : { params }) };
  }
  if (typeof error !== 'object' || error === null || !('isAxiosError' in error)) {
    return GENERATION_FAILURES.CONVERSION_FAILURE;
  }
  const code: unknown = Reflect.get(error, 'code');
  const response = Object(Reflect.get(error, 'response'));
  const status: unknown = Reflect.get(response, 'status');
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') {
    return GENERATION_FAILURES.STORAGE_TIMEOUT;
  }
  const verdict = scanVerdict(status, Reflect.get(response, 'data'));
  if (verdict !== null) {
    return verdict;
  }
  const { STORAGE_FAILED } = GENERATION_FAILURES;
  return typeof status === 'number'
    ? { code: STORAGE_FAILED.code, message: `${STORAGE_FAILED.message} (HTTP ${String(status)})` }
    : STORAGE_FAILED;
}
