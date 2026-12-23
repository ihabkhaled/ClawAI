import { CallEffect } from '../../../common/enums/call-effect.enum';
import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import type { ClaimDisposition } from '../types/run-ledger.types';

const NEVER_SENT: ReadonlySet<string> = new Set([
  InvokeErrorCode.CREDENTIAL_UNREADABLE,
  InvokeErrorCode.ADAPTER_MISSING,
]);

// What a result with no stated effect is taken to be: the call may have been sent and its end is not known.
const RESULT_UNKNOWN: ReadonlySet<string> = new Set([
  InvokeErrorCode.TIMED_OUT,
  InvokeErrorCode.ABORTED,
  InvokeErrorCode.ADAPTER_FAILED,
  InvokeErrorCode.RESULT_TOO_LARGE,
]);

/** True when the call surely failed before anything left: nothing was changed, and another call may take its place. */
function neverLeft(outcome: string, errorCode: string | null, effect?: CallEffect | null): boolean {
  return (
    effect === CallEffect.NOT_SENT ||
    outcome === InvokeOutcome.BLOCKED ||
    (errorCode !== null && NEVER_SENT.has(errorCode))
  );
}

/**
 * Was the request sent and its end not seen (our timeout, a cut connection, an oversized answer, a crash)? Such a call
 * may have changed something, so it is never repeated and never reported as "did not run". An explicit effect from
 * the executor decides; without one, the outcome and code are read the careful way.
 */
export function effectIsUnknown(
  outcome: string,
  errorCode: string | null,
  effect?: CallEffect | null,
): boolean {
  return (
    !neverLeft(outcome, errorCode, effect) &&
    (effect === CallEffect.UNKNOWN ||
      outcome === InvokeOutcome.TIMEOUT ||
      (errorCode !== null && RESULT_UNKNOWN.has(errorCode)))
  );
}

/**
 * What a claim becomes once its call ended. A call that never left frees the claim so another call may take its
 * place. A call whose end is not known is kept as UNKNOWN: it may have happened, so it is never repeated. Everything
 * else keeps the stored outcome.
 */
export function dispositionOf(
  outcome: string,
  errorCode: string | null,
  effect?: CallEffect | null,
): ClaimDisposition {
  if (neverLeft(outcome, errorCode, effect)) return 'RELEASE';
  return effectIsUnknown(outcome, errorCode, effect) ? 'KEEP_UNKNOWN' : 'KEEP';
}
