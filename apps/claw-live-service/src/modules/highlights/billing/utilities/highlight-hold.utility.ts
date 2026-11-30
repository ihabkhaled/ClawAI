import type { PaygHold } from '@claw/shared-entitlements';

/**
 * A handle to a hold known only by its id, for release and for a repeated finalize: the meter client
 * reads nothing but `metered` and `reservationId` there.
 */
export function highlightHoldHandle(reservationId: string): PaygHold {
  return {
    metered: true,
    reservationId,
    maxOutputTokens: 1,
    clamped: false,
    heldMicroUsd: 0,
    availableAfterMicroUsd: 0,
    reason: null,
  };
}

/** The handle of a hold that meters nothing: finalize and release of it call nobody. */
export function highlightUnmeteredHold(): PaygHold {
  return {
    metered: false,
    reservationId: null,
    maxOutputTokens: 1,
    clamped: false,
    heldMicroUsd: 0,
    availableAfterMicroUsd: 0,
    reason: null,
  };
}
