import { BillingErrorCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { BillingException } from '../../../../common/errors';
import { isGatewayRefusal, refusalDetails } from '../gateway-refusal.utility';

describe('gateway refusal', () => {
  it('treats a client error as a refusal', () => {
    expect(refusalDetails(400)).toEqual({ gatewayRefused: true });
    expect(refusalDetails(422)).toEqual({ gatewayRefused: true });
  });

  it('treats an undecided or server answer as unknown', () => {
    for (const status of [0, 200, 408, 409, 425, 429, 500, 503]) {
      expect(refusalDetails(status)).toBeUndefined();
    }
  });

  it('knows a refusal only by its mark or a gateway that was never called', () => {
    const marked = new BillingException(BillingErrorCode.GATEWAY_UNAVAILABLE, 400, {
      gatewayRefused: true,
    });
    expect(isGatewayRefusal(marked)).toBe(true);
    expect(isGatewayRefusal(new BillingException(BillingErrorCode.GATEWAY_NOT_CONFIGURED))).toBe(
      true,
    );
    expect(isGatewayRefusal(new BillingException(BillingErrorCode.GATEWAY_UNAVAILABLE))).toBe(
      false,
    );
    expect(isGatewayRefusal(new Error('timeout'))).toBe(false);
  });
});
