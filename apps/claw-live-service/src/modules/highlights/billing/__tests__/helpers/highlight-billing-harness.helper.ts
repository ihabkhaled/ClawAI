import type { PaygMeter } from '@claw/shared-entitlements';

import { HighlightChargeKind } from '../../../../../generated/prisma';
import { testPaygMeter } from '../../../../billing/__tests__/helpers/test-payg-meter.helper';
import type { HighlightFixedCharge } from '../../../contracts/types/highlight-charge.types';
import { HighlightFixedChargeManager } from '../../managers/highlight-fixed-charge.manager';
import { HighlightFixedHoldManager } from '../../managers/highlight-fixed-hold.manager';
import { HighlightSpendRecoveryManager } from '../../managers/highlight-spend-recovery.manager';
import { HighlightSpendManager } from '../../managers/highlight-spend.manager';
import { HighlightSpendRepository } from '../../repositories/highlight-spend.repository';
import { HighlightChargeService } from '../../services/highlight-charge.service';
import { FakeAuthCredit } from './fake-auth-credit.helper';
import { FakeHighlightMoneyDb } from './fake-highlight-money-db.helper';

export const FAKE_AUTH_URL = 'http://auth.test';

/** The real billing classes and the real PaygMeter over a fake database and a fake auth. */
export function highlightBillingHarness(): {
  db: FakeHighlightMoneyDb;
  auth: FakeAuthCredit;
  meter: PaygMeter;
  repository: HighlightSpendRepository;
  recovery: HighlightSpendRecoveryManager;
  fixed: HighlightFixedChargeManager;
  billing: HighlightChargeService;
} {
  const db = new FakeHighlightMoneyDb();
  const auth = new FakeAuthCredit();
  const meter = testPaygMeter(FAKE_AUTH_URL);
  const repository = new HighlightSpendRepository(db.asPrisma());
  const recovery = new HighlightSpendRecoveryManager(repository, meter);
  const spend = new HighlightSpendManager(repository, recovery);
  const fixed = new HighlightFixedChargeManager(
    repository,
    spend,
    new HighlightFixedHoldManager(meter),
  );
  return {
    db,
    auth,
    meter,
    repository,
    recovery,
    fixed,
    billing: new HighlightChargeService(fixed, spend),
  };
}

export function analysisCharge(
  overrides: Partial<HighlightFixedCharge> = {},
): HighlightFixedCharge {
  return {
    idempotencyKey: 'hl:job1:analysis:0-600',
    jobId: 'job1',
    userId: 'user1',
    kind: HighlightChargeKind.ANALYSIS,
    units: 10,
    amountMicroUsd: 120_000n,
    policyVersion: 1,
    signal: new AbortController().signal,
    ...overrides,
  };
}
