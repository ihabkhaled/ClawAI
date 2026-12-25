import { type HttpException, HttpStatus } from '@nestjs/common';
import { BillingErrorCode } from '@claw/shared-types';

import { planStartRefusal } from '../plan-start.utility';

const unavailable = (): Error => new Error('try again');

describe('planStartRefusal', () => {
  it('lets an allowed user start', () => {
    expect(planStartRefusal({ allowed: true }, unavailable)).toBeNull();
  });

  it('refuses at the limit with the plan limit code and no figure', () => {
    const refusal = planStartRefusal(
      {
        allowed: false,
        reason: 'LIMIT_REACHED',
        code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      },
      unavailable,
    );
    expect(refusal).toMatchObject({ status: HttpStatus.PAYMENT_REQUIRED });
    expect((refusal as HttpException).getResponse()).toEqual({
      message: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      errorCode: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    });
  });

  it.each(['TRY_AGAIN', 'INVALID_REQUEST', 'UNKNOWN_USER'] as const)(
    'answers %s with "try again", never "limit reached"',
    (reason) => {
      const refusal = planStartRefusal(
        { allowed: false, reason, code: BillingErrorCode.PAYG_PRICING_UNAVAILABLE },
        unavailable,
      );
      expect(refusal?.message).toBe('try again');
    },
  );
});
