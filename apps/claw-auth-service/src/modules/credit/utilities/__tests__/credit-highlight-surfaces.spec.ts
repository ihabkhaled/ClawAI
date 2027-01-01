import { PaygSurface } from '@claw/shared-types';
import { vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { WeightedUsageState } from '../../../../generated/prisma';
import { WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import {
  CREDIT_FIXED_PRICE_MIXED,
  CREDIT_FIXED_PRICE_NOT_ALLOWED,
  CREDIT_FIXED_PRICE_REQUIRED,
  FIXED_PRICE_SURFACES,
} from '../../constants/credit.constants';
import { reserveCreditSchema } from '../../dto/credit-internal.dto';
import type { CreditReserveInput } from '../../types/credit.types';
import { isFixedPriceSurface, reserveFixedPriceViolation } from '../credit-fixed-price.utility';
import { isFreeAllowanceEligible } from '../credit-free-allowance.utility';

// Highlight Studio bills two ways. HIGHLIGHT_STUDIO (source minutes, rendered clips) is priced by
// live-service's versioned policy. HIGHLIGHT_MODELS (the user's picks) is priced per token. One
// surface could not be both, and neither is on the free allowance.

const base = {
  userId: 'user-1',
  requestId: 'hl:job1:analysis:0-600',
  provider: 'CLAW_HIGHLIGHTS',
  model: 'highlight-studio',
  promptTokens: 0,
  cachedPromptTokens: 0,
  requestedMaxOutputTokens: 1,
};

const studio = {
  ...base,
  surface: PaygSurface.HIGHLIGHT_STUDIO,
  fixedCostMicroUsd: 120_000,
} as CreditReserveInput;

const pick = {
  ...base,
  requestId: 'hlm:job1:model:0:batch:0:0',
  provider: 'GEMINI',
  model: 'gemini-x',
  surface: PaygSurface.HIGHLIGHT_MODELS,
  promptTokens: 12_000,
  requestedMaxOutputTokens: 4096,
} as CreditReserveInput;

describe('the Highlight Studio surfaces', () => {
  it('HIGHLIGHT_STUDIO is fixed-price and HIGHLIGHT_MODELS is not', () => {
    expect(FIXED_PRICE_SURFACES).toEqual([
      PaygSurface.LIVE_INTELLIGENCE,
      PaygSurface.HIGHLIGHT_STUDIO,
      PaygSurface.DEEP_RESEARCH,
      PaygSurface.RESEARCH,
    ]);
    expect(isFixedPriceSurface(PaygSurface.HIGHLIGHT_STUDIO)).toBe(true);
    expect(isFixedPriceSurface(PaygSurface.HIGHLIGHT_MODELS)).toBe(false);
  });

  it('accepts the exact body live-service sends for a fixed unit', () => {
    expect(reserveCreditSchema.safeParse(studio).success).toBe(true);
    expect(reserveFixedPriceViolation(studio)).toBeNull();
  });

  it('requires a price on HIGHLIGHT_STUDIO and refuses token counts beside it', () => {
    expect(reserveFixedPriceViolation({ ...studio, fixedCostMicroUsd: undefined })).toBe(
      CREDIT_FIXED_PRICE_REQUIRED,
    );
    expect(reserveFixedPriceViolation({ ...studio, promptTokens: 1 })).toBe(
      CREDIT_FIXED_PRICE_MIXED,
    );
  });

  it('never lets a caller name its own price for a picked model call', () => {
    expect(reserveFixedPriceViolation(pick)).toBeNull();
    expect(reserveFixedPriceViolation({ ...pick, fixedCostMicroUsd: 1 })).toBe(
      CREDIT_FIXED_PRICE_NOT_ALLOWED,
    );
  });

  it('keeps both off the free credit allowance', () => {
    expect(isFreeAllowanceEligible(studio)).toBe(false);
    expect(isFreeAllowanceEligible(pick)).toBe(false);
  });

  // The rule Highlight billing is built around: only an OPEN hold is reused. A reserve repeated
  // after finalize or release takes a new hold, so live-service checks its own ledger first.
  it('reuses a hold by requestId only while it is RESERVED', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const repository = new WeightedUsageRepository(
      prismaDouble({ weightedUsageRecord: { findFirst } }),
    );

    await repository.findOpenPaygReservation('user-1', studio.requestId);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-1',
          requestId: studio.requestId,
          isPayg: true,
          state: WeightedUsageState.RESERVED,
        },
      }),
    );
  });
});
