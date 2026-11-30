// The two daily caps on what the platform pays (owner 2026-11-30): Free jobs have their own, 5 USD
// unless an administrator changed it, and paid jobs are never stopped by what Free jobs used. The
// real service and repository run over the in-memory money database; the real Postgres lock is
// proven by highlight-platform-budget.pg.spec.ts.

import { beforeEach, describe, expect, it } from 'vitest';

import { HighlightStage } from '../../../../generated/prisma';
import { FakeHighlightMoneyDb } from '../../billing/__tests__/helpers/fake-highlight-money-db.helper';
import { HighlightBudgetBucket } from '../enums/highlight-budget-bucket.enum';
import { HighlightBudgetOutcome } from '../enums/highlight-budget-outcome.enum';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';

let db: FakeHighlightMoneyDb;
let config: Record<string, unknown>;
let budget: HighlightPlatformBudgetService;
let keys = 0;

beforeEach(() => {
  db = new FakeHighlightMoneyDb();
  config = { platformDailyBudgetMicroUsd: 1_000_000, platformFreeDailyBudgetMicroUsd: 100_000 };
  budget = new HighlightPlatformBudgetService(
    new HighlightPlatformBudgetRepository(db.asPrisma()),
    { active: async () => ({ version: 1, config }) } as never,
  );
});

function reserve(bucket: HighlightBudgetBucket, reservedMicroUsd: bigint, dialPrefix?: string) {
  keys += 1;
  return budget.reserve({
    bucket,
    reservedMicroUsd,
    row: {
      idempotencyKey: `${dialPrefix ?? 'call:'}${String(keys)}`,
      jobId: 'job1',
      stage: HighlightStage.OBSERVE,
      provider: 'GEMINI',
      model: 'flash',
      units: 0,
    },
    ...(dialPrefix === undefined ? {} : { dialLimit: { keyPrefix: dialPrefix, max: 2 } }),
  });
}

describe('the platform’s daily caps', () => {
  it('reads each plan’s bucket from the job’s pinned plan', () => {
    expect(budget.bucketOf('free')).toBe(HighlightBudgetBucket.FREE);
    expect(budget.bucketOf('pro')).toBe(HighlightBudgetBucket.PAID);
    expect(budget.bucketOf(null)).toBe(HighlightBudgetBucket.PAID);
  });

  it('never stops a paid call because Free jobs used up their cap', async () => {
    await expect(reserve(HighlightBudgetBucket.FREE, 100_000n)).resolves.toBe(
      HighlightBudgetOutcome.RESERVED,
    );
    await expect(reserve(HighlightBudgetBucket.FREE, 1n)).resolves.toBe(
      HighlightBudgetOutcome.BUDGET_SPENT,
    );
    await expect(reserve(HighlightBudgetBucket.PAID, 1_000_000n)).resolves.toBe(
      HighlightBudgetOutcome.RESERVED,
    );
    await expect(budget.isSpent(HighlightBudgetBucket.PAID)).resolves.toBe(true);
  });

  it('counts what is still running, so calls in flight cannot pass the cap together', async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () => reserve(HighlightBudgetBucket.FREE, 30_000n)),
    );
    expect(outcomes.filter((one) => one === HighlightBudgetOutcome.RESERVED)).toHaveLength(3);
    expect(db.providerCosts.rows).toHaveLength(3);
  });

  it('gives back what a call did not use, and keeps an unknown cost at the fixed figure', async () => {
    await reserve(HighlightBudgetBucket.FREE, 100_000n);
    const [row] = db.providerCosts.rows;
    await budget.settle(String(row?.['idempotencyKey']), {
      costMicroUsd: 10n,
      inputTokens: 1,
      outputTokens: 1,
      latencyMs: 5,
      succeeded: true,
    });
    await expect(reserve(HighlightBudgetBucket.FREE, 99_990n)).resolves.toBe(
      HighlightBudgetOutcome.RESERVED,
    );
    for (const one of db.providerCosts.rows) one['costMicroUsd'] = null;
    // Two unknown calls count 50,000 each: the Free cap is spent.
    await expect(budget.isSpent(HighlightBudgetBucket.FREE)).resolves.toBe(true);
  });

  it('forgets a reservation that never dialled', async () => {
    await reserve(HighlightBudgetBucket.FREE, 100_000n);
    await budget.discard(String(db.providerCosts.rows[0]?.['idempotencyKey']));
    expect(db.providerCosts.rows).toHaveLength(0);
  });

  it('counts only today, in UTC', async () => {
    db.providerCosts.insert({
      idempotencyKey: 'yesterday',
      costMicroUsd: 100_000n,
      freeJob: true,
      createdAt: new Date(Date.now() - 86_400_000),
    });
    await expect(budget.isSpent(HighlightBudgetBucket.FREE)).resolves.toBe(false);
  });

  it('caps the dials of one request id in the same step', async () => {
    const dial = () => reserve(HighlightBudgetBucket.FREE, 1n, 'pick:r1#');
    await expect(Promise.all([dial(), dial(), dial()])).resolves.toEqual([
      HighlightBudgetOutcome.RESERVED,
      HighlightBudgetOutcome.RESERVED,
      HighlightBudgetOutcome.DIALLED_OUT,
    ]);
  });

  it('uses 5 USD for Free while the policy sets no Free cap', async () => {
    delete config['platformFreeDailyBudgetMicroUsd'];
    await expect(reserve(HighlightBudgetBucket.FREE, 5_000_000n)).resolves.toBe(
      HighlightBudgetOutcome.RESERVED,
    );
    await expect(reserve(HighlightBudgetBucket.FREE, 1n)).resolves.toBe(
      HighlightBudgetOutcome.BUDGET_SPENT,
    );
  });
});
