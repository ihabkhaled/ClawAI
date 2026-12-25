import { HttpStatus } from '@nestjs/common';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import { DirectResearchMoneyService } from '../services/direct-research-money.service';
import { ResearchSpendService } from '../services/research-spend.service';

const payg = { mayStart: vi.fn(), recordPlatformCost: vi.fn() };
const entries = { addDirect: vi.fn() };
const settings = {
  current: vi.fn().mockResolvedValue({
    settings: { unitCosts: { search: {}, platformCall: 0, pageFetch: 700, pageExtract: 0 } },
  }),
};

describe('money for a direct search or page read', () => {
  let spend: ResearchSpendService;
  let money: DirectResearchMoneyService;
  const read = (units: number): Promise<string> => {
    spend.record('u1', ResearchSpendKind.FETCH, units);
    return Promise.resolve('page');
  };

  beforeEach(() => {
    vi.clearAllMocks();
    spend = new ResearchSpendService(settings as never, entries as never);
    money = new DirectResearchMoneyService(payg as never, spend);
    payg.mayStart.mockResolvedValue({ allowed: true });
    payg.recordPlatformCost.mockResolvedValue({ status: 'RECORDED' });
  });

  it('asks first, then records what the call cost for that user', async () => {
    await expect(money.run('u1', () => read(1))).resolves.toBe('page');
    expect(payg.mayStart).toHaveBeenCalledWith({ userId: 'u1', surface: PaygSurface.CHAT });
    await vi.waitFor(() => expect(payg.recordPlatformCost).toHaveBeenCalledTimes(1));
    expect(payg.recordPlatformCost.mock.calls[0]?.[0]).toMatchObject({
      userId: 'u1',
      surface: PaygSurface.CHAT,
      costMicroUsd: 700,
      requestId: expect.stringMatching(/^research:direct:/u),
    });
    await vi.waitFor(() => expect(entries.addDirect).toHaveBeenCalledTimes(1));
  });

  it('refuses at the money limit with 402, before the work', async () => {
    payg.mayStart.mockResolvedValue({ allowed: false, reason: 'LIMIT_REACHED' });
    const work = vi.fn();
    await expect(money.run('u1', work)).rejects.toMatchObject({
      status: HttpStatus.PAYMENT_REQUIRED,
      code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    });
    expect(work).not.toHaveBeenCalled();
    expect(payg.mayStart).toHaveBeenCalledTimes(1);
  });

  it('asks once more when auth gave no answer, then says try again', async () => {
    payg.mayStart.mockResolvedValue({ allowed: false, reason: 'TRY_AGAIN' });
    const work = vi.fn();
    await expect(money.run('u1', work)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
    expect(payg.mayStart).toHaveBeenCalledTimes(2);
    expect(work).not.toHaveBeenCalled();
  });

  it('records nothing for a call that cost nothing', async () => {
    await money.run('u1', () => read(0));
    await new Promise((resolve) => setImmediate(resolve));
    expect(payg.recordPlatformCost).not.toHaveBeenCalled();
  });

  it('records what was spent even when the work then fails', async () => {
    await expect(
      money.run('u1', async () => {
        await read(1);
        throw new Error('later step');
      }),
    ).rejects.toThrow('later step');
    await vi.waitFor(() => expect(payg.recordPlatformCost).toHaveBeenCalledTimes(1));
  });

  it('sends the same record once more when auth did not take it', async () => {
    payg.recordPlatformCost.mockResolvedValueOnce({ status: 'KEEP' });
    await money.run('u1', () => read(1));
    await vi.waitFor(() => expect(payg.recordPlatformCost).toHaveBeenCalledTimes(2));
    const [first, second] = payg.recordPlatformCost.mock.calls;
    expect(second?.[0]).toEqual(first?.[0]);
  });

  it('leaves out of the record what bought credit already paid', async () => {
    await money.run('u1', async () => {
      await read(2);
      spend.notePaid('u1', 700);
    });
    await vi.waitFor(() => expect(payg.recordPlatformCost).toHaveBeenCalledTimes(1));
    expect(payg.recordPlatformCost.mock.calls[0]?.[0]).toMatchObject({ costMicroUsd: 700 });
  });
});
