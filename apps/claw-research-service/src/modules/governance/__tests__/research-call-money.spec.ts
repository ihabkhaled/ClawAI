import { RESEARCH_UNPRICED_MODEL } from '@claw/shared-constants';
import { PaygCreditExhaustedError } from '@claw/shared-entitlements';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { ResearchUsageService } from '../../../common/services/research-usage.service';
import { runOnJobBudget } from '../../../common/utilities/deep-job-budget-scope.utility';
import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { ResearchCallMoneyService } from '../services/research-call-money.service';

const held = { metered: true, reservationId: 'res-1' };

const make = (prices: Record<string, number> = { EXA: 7_000, SERPAPI: 0 }) => {
  const payg = {
    reserve: vi.fn().mockResolvedValue(held),
    finalize: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
  };
  const spend = { notePaid: vi.fn() };
  const settings = {
    current: vi.fn().mockResolvedValue({
      settings: {
        unitCosts: { search: prices, platformCall: 100, pageFetch: 0, pageExtract: 300 },
      },
    }),
  };
  const entitlements = {
    reserveFeatureUsage: vi.fn().mockResolvedValue({ allowed: true, reservationId: 'hold-1' }),
    settleFeatureUsage: vi.fn().mockResolvedValue(undefined),
  };
  const money = new ResearchCallMoneyService(payg as never, settings as never, spend as never);
  return {
    payg,
    spend,
    entitlements,
    service: new ResearchUsageService(entitlements as never, money),
  };
};

const exa = { kind: 'EXA', costMicroUsdPerCall: null } as never;

describe('one search or page read held as money', () => {
  it('holds the vendor price under the request id and settles it once', async () => {
    const { service, payg, spend, entitlements } = make();
    const id = await service.reserve('u1', 'WEB_SEARCH', 'run:p:1', exa);

    expect(payg.reserve).toHaveBeenCalledWith({
      userId: 'u1',
      requestId: 'research:run:p:1',
      provider: 'RESEARCH',
      model: 'web-search',
      surface: PaygSurface.RESEARCH,
      promptTokens: 0,
      requestedMaxOutputTokens: 1,
      fixedCostMicroUsd: 7_000,
    });
    await service.settle(id, 'CONSUME');
    await service.settle(id, 'CONSUME');

    expect(payg.finalize).toHaveBeenCalledOnce();
    expect(payg.finalize.mock.calls[0]?.[2]).toEqual({ fixedCostMicroUsd: 7_000 });
    expect(spend.notePaid).toHaveBeenCalledWith('u1', 7_000);
    expect(entitlements.settleFeatureUsage).toHaveBeenCalledWith('hold-1', 'CONSUME');
  });

  it('releases the money when the search fails', async () => {
    const { service, payg, spend } = make();
    await service.settle(await service.reserve('u1', 'WEB_SEARCH', 'r', exa), 'RELEASE');

    expect(payg.release).toHaveBeenCalledWith(held, 'PROVIDER_ERROR');
    expect(payg.finalize).not.toHaveBeenCalled();
    expect(spend.notePaid).not.toHaveBeenCalled();
  });

  it('asks nothing for a vendor priced 0', async () => {
    const { service, payg } = make();
    await expect(
      service.reserve('u1', 'WEB_SEARCH', 'r', { kind: 'SERPAPI' } as never),
    ).resolves.toBe('hold-1');
    expect(payg.reserve).not.toHaveBeenCalled();
  });

  it.each(['SEARXNG', 'OLLAMA_WEB'])('asks nothing for %s with no stored price', async (kind) => {
    const { service, payg } = make({});
    await service.reserve('u1', 'WEB_SEARCH', 'r', { kind } as never);
    expect(payg.reserve).not.toHaveBeenCalled();
  });

  it('asks auth about a vendor with no stored price, naming it unpriced', async () => {
    const { service, payg } = make();
    await service.reserve('u1', 'WEB_SEARCH', 'r', { kind: 'TAVILY' } as never);

    expect(payg.reserve.mock.calls[0]?.[0]).toMatchObject({
      model: RESEARCH_UNPRICED_MODEL,
      fixedCostMicroUsd: 0,
    });
  });

  it('prices a platform call, a page extraction and a row with its own price', async () => {
    const { service, payg } = make();
    await service.reserve('u1', 'WEB_SEARCH', 'a');
    await service.reserve('u1', 'WEB_EXTRACT', 'b');
    await service.reserve('u1', 'WEB_SEARCH', 'c', {
      kind: 'EXA',
      costMicroUsdPerCall: 600,
    } as never);

    expect(payg.reserve.mock.calls.map((call) => call[0].fixedCostMicroUsd)).toEqual([
      100, 300, 600,
    ]);
  });

  it('refuses the call at the money limit and gives the allowance unit back', async () => {
    const { service, payg, entitlements } = make();
    payg.reserve.mockRejectedValue(
      new PaygCreditExhaustedError(BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED, 0, 7_000),
    );

    const refusal = await service.reserve('u1', 'WEB_SEARCH', 'r', exa).catch((e: unknown) => e);

    expect(isAllowanceRefusal(refusal)).toBe(true);
    expect(refusal).toMatchObject({ code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED });
    expect(entitlements.settleFeatureUsage).toHaveBeenCalledWith('hold-1', 'RELEASE');
  });

  it('asks on every new search, not once per run', async () => {
    const { service, payg } = make();
    await service.reserve('u1', 'WEB_SEARCH', 'r:1', exa);
    await service.reserve('u1', 'WEB_SEARCH', 'r:2', exa);

    expect(payg.reserve).toHaveBeenCalledTimes(2);
  });

  it('holds money, not the allowance, inside an included Deep research job', async () => {
    const { service, payg, entitlements } = make();
    const id = await runOnJobBudget(
      'u1',
      () => service.reserve('u1', 'WEB_SEARCH', 'r', exa),
      true,
    );

    expect(entitlements.reserveFeatureUsage).not.toHaveBeenCalled();
    expect(payg.reserve).toHaveBeenCalledOnce();
    await service.settle(id, 'CONSUME');
    expect(payg.finalize).toHaveBeenCalledOnce();
    expect(entitlements.settleFeatureUsage).not.toHaveBeenCalled();
  });

  it('holds nothing inside a bought Deep research job: it is already paid', async () => {
    const { service, payg } = make();
    await expect(
      runOnJobBudget('u1', () => service.reserve('u1', 'WEB_SEARCH', 'r', exa)),
    ).resolves.toBeNull();
    expect(payg.reserve).not.toHaveBeenCalled();
  });
});
