import { BillingErrorCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { PAYG_CREDIT_ERROR_MESSAGES } from '../../constants/payg.constants';

describe('the meter refusal at the plan monthly usage limit', () => {
  it('names the plan limit, not the credit', () => {
    expect(PAYG_CREDIT_ERROR_MESSAGES[BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED]).toBe(
      'Monthly plan usage limit reached',
    );
  });
});
