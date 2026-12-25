import { BillingErrorCode } from '@claw/shared-types';

import { BillingException } from '../../../common/errors';

// invariant(protocol): client errors after which the gateway may still have acted, or may yet act.
const UNDECIDED_CLIENT_STATUSES: readonly number[] = [408, 409, 425, 429];

/** Marks an exception as "the gateway answered no": only then is it known that no money moved. */
export function refusalDetails(status: number): Record<string, unknown> | undefined {
  const isRefusal = status >= 400 && status < 500 && !UNDECIDED_CLIENT_STATUSES.includes(status);
  return isRefusal ? { gatewayRefused: true } : undefined;
}

/** A timeout, a server error or an unreadable answer is not a refusal. */
export function isGatewayRefusal(error: unknown): boolean {
  return (
    error instanceof BillingException &&
    (error.code === BillingErrorCode.GATEWAY_NOT_CONFIGURED ||
      error.details?.['gatewayRefused'] === true)
  );
}
