import { GENERATION_FAILURES } from '../constants/generation-failure.constants';

/**
 * The stage and reason of a failed generation (ADR-312). Only the storage step talks HTTP, so an
 * HTTP error is a save that failed; anything else failed while the file was being built.
 */
export function describeGenerationFailure(error: unknown): { code: string; message: string } {
  if (typeof error !== 'object' || error === null || !('isAxiosError' in error)) {
    return GENERATION_FAILURES.CONVERSION_FAILURE;
  }
  const code: unknown = Reflect.get(error, 'code');
  const status: unknown = Reflect.get(Reflect.get(error, 'response') ?? {}, 'status');
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') {
    return GENERATION_FAILURES.STORAGE_TIMEOUT;
  }
  const { STORAGE_FAILED } = GENERATION_FAILURES;
  return typeof status === 'number'
    ? { code: STORAGE_FAILED.code, message: `${STORAGE_FAILED.message} (HTTP ${String(status)})` }
    : STORAGE_FAILED;
}
