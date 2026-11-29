import type { PaygReleaseReason } from '@claw/shared-entitlements';

import type { AssembledContext } from '../types/context.types';
import { isAbortedSignal } from './media-metadata.utility';

/** The context of a call that must stop with its caller's deadline; unchanged when there is none. */
export function withCallDeadline(
  context: AssembledContext,
  deadline: AbortSignal | undefined,
): AssembledContext {
  return deadline === undefined ? context : { ...context, callAbortSignal: deadline };
}

/** Why a hold goes back: TIMEOUT once the caller's deadline passed, else the reason the call site gives. */
export function releaseReasonFor(
  deadline: AbortSignal | undefined,
  otherwise: PaygReleaseReason = 'PROVIDER_ERROR',
): PaygReleaseReason {
  return isAbortedSignal(deadline) ? 'TIMEOUT' : otherwise;
}
