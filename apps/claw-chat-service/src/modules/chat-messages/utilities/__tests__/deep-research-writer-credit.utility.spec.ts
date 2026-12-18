import { BillingErrorCode } from '@claw/shared-types';

import type { DeepResearchWalletFacts } from '../../types/deep-research.types';
import { writerCreditRefusal } from '../deep-research-writer-credit.utility';

function wallet(over: Partial<DeepResearchWalletFacts> = {}): DeepResearchWalletFacts {
  return {
    availableMicroUsd: 0,
    purchasedMicroUsd: 0,
    adminBypass: false,
    meteringEnabled: true,
    freeAllowance: { limit: 10, used: 3, remaining: 7, meterUsedPercent: 30 },
    ...over,
  };
}

const spent = { limit: 10, used: 10, remaining: 0, meterUsedPercent: 100 };

describe('writerCreditRefusal', () => {
  it('refuses a credit model when a capped plan has no free requests left (the 2026-12-18 job)', () => {
    expect(writerCreditRefusal('GEMINI', wallet({ freeAllowance: spent }))).toBe(
      BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
    );
  });

  it('refuses when the meter is spent even with requests left', () => {
    const meter = { limit: 10, used: 2, remaining: 8, meterUsedPercent: 100 };
    expect(writerCreditRefusal('OPENAI', wallet({ freeAllowance: meter }))).toBe(
      BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
    );
  });

  it('refuses a capped plan whatever the grant holds, as the reservation does', () => {
    expect(
      writerCreditRefusal('GEMINI', wallet({ freeAllowance: spent, availableMicroUsd: 5_000_000 })),
    ).toBe(BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED);
  });

  it('lets a capped plan with requests left through', () => {
    expect(writerCreditRefusal('GEMINI', wallet())).toBeNull();
  });

  it('lets a user with purchased credit through while the wallet can pay', () => {
    expect(
      writerCreditRefusal(
        'GEMINI',
        wallet({
          freeAllowance: spent,
          purchasedMicroUsd: 2_000_000,
          availableMicroUsd: 2_000_000,
        }),
      ),
    ).toBeNull();
  });

  it('refuses a wallet with nothing left and no free requests as credit exhausted', () => {
    expect(
      writerCreditRefusal(
        'GEMINI',
        wallet({ freeAllowance: null, purchasedMicroUsd: 1, availableMicroUsd: 0 }),
      ),
    ).toBe(BillingErrorCode.PAYG_CREDIT_EXHAUSTED);
  });

  it('falls back to the free requests of an unlimited allowance when the wallet is empty', () => {
    const unlimited = { limit: null, used: 4, remaining: null, meterUsedPercent: null };
    expect(writerCreditRefusal('GEMINI', wallet({ freeAllowance: unlimited }))).toBeNull();
  });

  it('never refuses an included model, an administrator or a plan with metering off and no cap', () => {
    expect(writerCreditRefusal('OLLAMA', wallet({ freeAllowance: spent }))).toBeNull();
    expect(
      writerCreditRefusal('GEMINI', wallet({ freeAllowance: spent, adminBypass: true })),
    ).toBeNull();
    expect(
      writerCreditRefusal('GEMINI', wallet({ meteringEnabled: false, freeAllowance: null })),
    ).toBeNull();
  });

  it('still enforces a capped count with the kill switch off', () => {
    expect(
      writerCreditRefusal(
        'GEMINI',
        wallet({ meteringEnabled: false, purchasedMicroUsd: 9_000_000, freeAllowance: spent }),
      ),
    ).toBe(BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED);
  });
});
