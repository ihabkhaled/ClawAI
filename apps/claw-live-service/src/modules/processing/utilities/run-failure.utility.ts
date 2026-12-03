import { LiveRunFailureCode } from '../../../common/enums/live-run-failure-code.enum';
import { RUN_FAILURE_CODE_BY_ERROR } from '../constants/processing.constants';

/** The viewer's reason for a worker or source error (its message is a code), or null when none is known. */
export function liveRunFailureCodeOf(error: unknown): LiveRunFailureCode | null {
  return error instanceof Error ? (RUN_FAILURE_CODE_BY_ERROR.get(error.message) ?? null) : null;
}

/** The stored `failureCode` as a known reason; anything else (older rows included) is the plain FAILED. */
export function toLiveRunFailureCode(stored: string | null): LiveRunFailureCode {
  return (
    Object.values(LiveRunFailureCode).find((code) => code === stored) ?? LiveRunFailureCode.FAILED
  );
}
