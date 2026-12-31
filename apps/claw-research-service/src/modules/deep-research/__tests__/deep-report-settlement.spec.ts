import { DeepResearchSettlement } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { makeJob } from './deep-research-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const MINUTE = 60_000;

describe('the final price waits for the cost of the report', () => {
  const charges = { closeOpen: vi.fn(async () => 0) };
  const reportCharges = { countHeld: vi.fn(async () => 1) };
  const allowance = { settle: vi.fn() };
  const jobs = {
    findById: vi.fn(),
    markSettled: vi.fn(async () => true),
    noteSettleTry: vi.fn(async () => true),
  };
  const settlement = new DeepJobSettlementService(
    jobs as never,
    allowance as never,
    undefined,
    undefined,
    new DeepJobLedgerService(charges as never),
    undefined,
    reportCharges as never,
    new DeepPlannerLimitsService(),
  );
  const ended = (minutesAgo: number, over: Parameters<typeof makeJob>[0] = {}): void => {
    jobs.findById.mockResolvedValue(
      makeJob({
        status: ResearchJobStatus.COMPLETED,
        billing: ResearchJobBilling.PAID,
        requestKey: 'page:1',
        pricePolicyVersion: 2,
        reportMarkdown: 'the report',
        searchesAnswered: 3,
        settledAt: null,
        finishedAt: new Date(Date.now() - minutesAgo * MINUTE),
        ...over,
      }),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    reportCharges.countHeld.mockResolvedValue(1);
  });

  it('is not told while a report call is not booked, and nothing is closed under it', async () => {
    ended(1);

    await expect(settlement.settle('job-1')).resolves.toBe(false);
    expect(charges.closeOpen).not.toHaveBeenCalled();
    expect(allowance.settle).not.toHaveBeenCalled();
    expect(jobs.noteSettleTry).toHaveBeenCalledOnce();
  });

  it('is told once every report call is booked', async () => {
    ended(1);
    reportCharges.countHeld.mockResolvedValue(0);

    await expect(settlement.settle('job-1')).resolves.toBe(true);
    expect(allowance.settle).toHaveBeenCalledWith(
      expect.objectContaining({ settlement: DeepResearchSettlement.CONSUME }),
    );
  });

  it('waits the same way when the owner cancelled while the report was written', async () => {
    const cancelled = {
      status: ResearchJobStatus.CANCELLED,
      stopReason: DeepJobStopReason.CANCELLED_BY_USER,
      reportMarkdown: null,
    };
    ended(1, { ...cancelled, costMicroUsd: 500n });
    await expect(settlement.settle('job-1')).resolves.toBe(false);
    expect(allowance.settle).not.toHaveBeenCalled();

    // The report call was booked: its cost is part of what the cancel is charged for.
    reportCharges.countHeld.mockResolvedValue(0);
    ended(1, { ...cancelled, costMicroUsd: 700n });
    await expect(settlement.settle('job-1')).resolves.toBe(true);
    expect(allowance.settle).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        settlement: DeepResearchSettlement.CONSUME,
        spentMicroUsd: 700,
      }),
    );
  });

  it('is told without the missing cost after the wait: the platform carries it', async () => {
    ended(31);

    await expect(settlement.settle('job-1')).resolves.toBe(true);
    expect(charges.closeOpen).toHaveBeenCalledOnce();
    expect(allowance.settle).toHaveBeenCalledOnce();
  });

  it.each([
    ['gives everything back', { reportMarkdown: null }, true],
    ['follows the older price rule', { pricePolicyVersion: 1 }, true],
  ])('never waits for a job that %s', async (_name, over, told) => {
    ended(1, over);

    await expect(settlement.settle('job-1')).resolves.toBe(told);
    expect(reportCharges.countHeld).not.toHaveBeenCalled();
    expect(allowance.settle).toHaveBeenCalledOnce();
  });
});
