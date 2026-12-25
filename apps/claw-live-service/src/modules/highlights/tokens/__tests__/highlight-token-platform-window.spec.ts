// A job the platform pays takes no credit, so bought credit never carries it past a token window.
import type { EntitlementsAdapter } from '@claw/shared-entitlements';
import { describe, expect, it, vi } from 'vitest';

import { HighlightTokenReserveKind } from '../../contracts/enums/highlight-token-reserve-kind.enum';
import { HighlightTokenQuotaClient } from '../clients/highlight-token-quota.client';
import { HighlightTokenMeterManager } from '../managers/highlight-token-meter.manager';
import { MemoryTokenHolds } from './support/highlight-token-hold.memory';

const meterFor = (slug: string): HighlightTokenMeterManager => {
  const holds = new MemoryTokenHolds();
  holds.generations.set('job1', 1);
  const adapter = {
    getEntitlements: vi.fn().mockResolvedValue({
      plan: { slug },
      quota: {
        dailyLimit: 1_000,
        used: 1_000,
        remaining: 0,
        unlimited: false,
        adminBypass: false,
        boughtCreditContinues: true,
      },
    }),
    reserveQuota: vi.fn().mockResolvedValue({ ok: true, estimate: 500 }),
  } as unknown as EntitlementsAdapter;
  return new HighlightTokenMeterManager(
    holds.asRepository(),
    new HighlightTokenQuotaClient(adapter),
  );
};

const call = {
  jobId: 'job1',
  userId: 'user1',
  holdKey: 'hlm:job1:a',
  requestId: 'hlm:job1:a',
  estimatedTokens: 500,
};

describe('the token windows of a Highlight call', () => {
  it('stay for a Free job the platform pays, even with bought credit', async () => {
    await expect(meterFor('free').reserve(call)).resolves.toMatchObject({
      kind: HighlightTokenReserveKind.EMPTY,
    });
  });

  it('stay when the user moved to a paid plan while a Free job runs', async () => {
    await expect(meterFor('pro').reserve(call)).resolves.toMatchObject({
      kind: HighlightTokenReserveKind.EMPTY,
    });
  });
});
