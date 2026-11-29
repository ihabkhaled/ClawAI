import { PaygSurface } from '@claw/shared-types';

import { isFixedPriceSurface, reserveFixedPriceViolation } from '../credit-fixed-price.utility';
import { isFreeAllowanceEligible } from '../credit-free-allowance.utility';
import type { CreditReserveInput } from '../../types/credit.types';

// Live "Enhance" billed under LIVE_INTELLIGENCE, a fixed-price surface, so every call was refused.
// Its own surface is priced per token like chat; it is not on the free allowance.
describe('the LIVE_ENHANCE surface', () => {
  const tokenPriced = {
    surface: PaygSurface.LIVE_ENHANCE,
    promptTokens: 900,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 1_000,
  } as CreditReserveInput;

  it('is priced by the model rate, and a token-priced reserve is accepted', () => {
    expect(isFixedPriceSurface(PaygSurface.LIVE_ENHANCE)).toBe(false);
    expect(reserveFixedPriceViolation(tokenPriced)).toBeNull();
  });

  it('was refused under the fixed-price Live surface', () => {
    expect(
      reserveFixedPriceViolation({ ...tokenPriced, surface: PaygSurface.LIVE_INTELLIGENCE }),
    ).not.toBeNull();
  });

  it('does not use the free credit allowance until someone decides it should', () => {
    expect(isFreeAllowanceEligible(tokenPriced)).toBe(false);
  });
});
