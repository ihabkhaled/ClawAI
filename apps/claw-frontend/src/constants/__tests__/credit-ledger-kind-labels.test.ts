import { CreditLedgerKind } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { CREDIT_LEDGER_KIND_LABEL_KEYS } from '@/constants/credit.constants';
import { en } from '@/lib/i18n/locales/en';

describe('the wallet history labels', () => {
  it('gives every ledger kind its own label key, in the English text too', () => {
    const kinds = Object.values(CreditLedgerKind);
    const keys = kinds.map((kind) => CREDIT_LEDGER_KIND_LABEL_KEYS[kind]);
    expect(new Set(keys).size).toBe(kinds.length);
    const labels = en.billing.credit.kind as Record<string, string>;
    for (const kind of kinds) {
      expect(labels[kind], kind).toBeTruthy();
    }
  });

  it('says an unused budget came back, not that a provider failed', () => {
    const labels = en.billing.credit.kind as Record<string, string>;
    expect(labels[CreditLedgerKind.BUDGET_REFUND]).toBe('Unused research budget returned');
    expect(labels[CreditLedgerKind.PROVIDER_FAILURE_REFUND]).toMatch(/provider failure/i);
  });
});
