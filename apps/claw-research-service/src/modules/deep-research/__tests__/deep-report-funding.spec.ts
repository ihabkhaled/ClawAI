import {
  DeepResearchReportCallOutcome as Outcome,
  DeepResearchReportCallRefusal as Refusal,
} from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ResearchChargeStatus,
  type ResearchJob,
  ResearchJobStatus,
} from '../../../generated/prisma';
import {
  deepReportCallOpenSchema,
  deepReportCallResultSchema,
  deepReportFundingSchema,
} from '../dto/deep-report-funding.dto';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepReportFundingService } from '../services/deep-report-funding.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { reportReserveOf } from '../utilities/deep-report-funding.utility';
import { modelRates } from './deep-report-funding-fixture';
import { makeJob } from './deep-research-harness';

const policies = vi.hoisted(() => ({ list: [1, 2] }));
vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  get DEEP_IMPLEMENTED_PRICE_POLICIES() {
    return policies.list;
  },
}));

const OPEN = {
  userId: 'user-1',
  operationId: 'a1:section-1',
  provider: 'GEMINI',
  model: 'writer-1',
  promptTokens: 10_000,
  maxOutputTokens: 2000,
  minOutputTokens: 400,
};
const USAGE = {
  inputTokens: 5000,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 1000,
};

const ROW = {
  id: 'grant-1',
  operationId: 'report:a1:section-1',
  status: ResearchChargeStatus.HELD as ResearchChargeStatus,
  maxMicroUsd: 30n,
  createdAt: new Date('2026-12-30T12:00:00Z'),
  modelRates: modelRates(),
};

describe('the money a report is written with', () => {
  let job: ResearchJob;
  /** The row of the asked operation, when it was granted before. */
  let known: typeof ROW | null;
  const reportCharges = { hold: vi.fn(), find: vi.fn() };
  const charges = { settle: vi.fn(), release: vi.fn(), unknown: vi.fn() };
  const rates = { of: vi.fn() };
  let funding: DeepReportFundingService;

  beforeEach(() => {
    vi.resetAllMocks();
    policies.list = [1, 2];
    job = makeJob({
      status: ResearchJobStatus.WRITING,
      pricePolicyVersion: 2,
      maxCostMicroUsd: 1000n,
      finalizationReserveMicroUsd: 100n,
    });
    reportCharges.hold.mockResolvedValue({ result: DeepJobHoldResult.HELD, grantId: 'grant-1' });
    known = null;
    reportCharges.find.mockImplementation(async (_jobId: string, by: { operationId?: string }) =>
      by.operationId === undefined ? ROW : known,
    );
    charges.settle.mockResolvedValue(true);
    charges.release.mockResolvedValue(true);
    charges.unknown.mockResolvedValue(true);
    rates.of.mockImplementation(async () => modelRates());
    funding = new DeepReportFundingService(
      {
        findOwned: async (id: string, user: string) =>
          id === job.id && user === job.userId ? job : null,
      } as never,
      reportCharges as never,
      charges as never,
      rates as never,
      new DeepPlannerLimitsService(),
    );
  });

  it('answers what is left and the highest price of each model with a price of its own', async () => {
    rates.of.mockImplementation(async (_provider: string, model: string) =>
      model === 'unpriced'
        ? null
        : modelRates({
            reasoningPerMillionMicroUsd: 12_000,
            longContextInputPerMillionMicroUsd: 2000,
          }),
    );

    await expect(
      funding.terms(job.id, {
        userId: 'user-1',
        models: [
          { provider: 'GEMINI', model: 'writer-1' },
          { provider: 'GEMINI', model: 'unpriced' },
        ],
      }),
    ).resolves.toEqual({
      waiting: true,
      reserveMicroUsd: 100,
      models: [
        {
          provider: 'GEMINI',
          model: 'writer-1',
          inputPerMillionMicroUsd: 2000,
          outputPerMillionMicroUsd: 12_000,
        },
      ],
    });
  });

  it('holds the most the call can cost and grants it once, for this job and a short time', async () => {
    const answer = await funding.open(job.id, OPEN, new Date('2026-12-30T12:00:00Z'));

    expect(reportCharges.hold).toHaveBeenCalledWith({
      jobId: job.id,
      operationId: 'report:a1:section-1',
      maxMicroUsd: 30,
      modelRates: modelRates(),
      createdAt: new Date('2026-12-30T12:00:00Z'),
    });
    expect(answer).toEqual({
      granted: true,
      grant: {
        grantId: 'grant-1',
        jobId: job.id,
        operationId: 'a1:section-1',
        provider: 'GEMINI',
        model: 'writer-1',
        maxOutputTokens: 2000,
        expiresAt: '2026-12-30T12:15:00.000Z',
      },
    });
  });

  it('grants a second review from its own line, never from the report money', async () => {
    job.finalizationReserveMicroUsd = 0n;
    job.optionCaps = [{ key: 'SECOND_REVIEW', maxCostMicroUsd: 50, plannedUnits: 1 }];
    Object.assign(charges, { optionUsageOf: vi.fn(async () => new Map()) });

    const answer = await funding.open(job.id, { ...OPEN, lineKey: 'SECOND_REVIEW' } as never);

    expect(answer).toMatchObject({ granted: true });
    expect(reportCharges.hold.mock.calls[0]?.[0]).toMatchObject({ lineKey: 'SECOND_REVIEW' });
    expect(deepReportCallOpenSchema.safeParse({ ...OPEN, lineKey: 'BASE' }).success).toBe(false);
  });

  it('grants a shorter answer when the money left covers less, and never above it', async () => {
    job.finalizationReserveMicroUsd = 20n;

    const answer = await funding.open(job.id, OPEN);

    expect(answer).toMatchObject({ granted: true, grant: { maxOutputTokens: 1000 } });
    expect(reportCharges.hold.mock.calls[0]?.[0]).toMatchObject({ maxMicroUsd: 20 });
  });

  it.each([0n, 9n, 13n])(
    'refuses when %s is left: too little for the least answer',
    async (left) => {
      job.finalizationReserveMicroUsd = left;

      await expect(funding.open(job.id, OPEN)).resolves.toEqual({
        granted: false,
        refusal: Refusal.NO_ROOM,
      });
      expect(reportCharges.hold).not.toHaveBeenCalled();
    },
  );

  it('gives a job without a limit what was asked for', async () => {
    job.maxCostMicroUsd = null;
    job.finalizationReserveMicroUsd = 0n;

    await expect(funding.open(job.id, OPEN)).resolves.toMatchObject({
      granted: true,
      grant: { maxOutputTokens: 2000 },
    });
  });

  it('passes on that no room was found', async () => {
    reportCharges.hold.mockResolvedValue({ result: DeepJobHoldResult.NO_ROOM });

    await expect(funding.open(job.id, OPEN)).resolves.toEqual({
      granted: false,
      refusal: Refusal.NO_ROOM,
    });
  });

  it('repeats a grant word for word while its call is open, whatever is left now (L1)', async () => {
    const createdAt = new Date('2026-12-30T12:00:00Z');
    known = { ...ROW, maxMicroUsd: 30n, createdAt };
    job.finalizationReserveMicroUsd = 0n;

    const answer = await funding.open(job.id, OPEN, new Date('2026-12-30T12:05:00Z'));
    expect(answer).toMatchObject({
      granted: true,
      grant: {
        grantId: 'grant-1',
        operationId: OPEN.operationId,
        maxOutputTokens: 2000,
        // From the first answer on, not from this one.
        expiresAt: '2026-12-30T12:15:00.000Z',
      },
    });
    expect(reportCharges.hold).not.toHaveBeenCalled();
  });

  it.each([
    ['already ended', { status: ResearchChargeStatus.SETTLED }],
    ['given back', { status: ResearchChargeStatus.RELEASED }],
    ['of another model', { modelRates: modelRates({ model: 'dearer' }) }],
    ['smaller than what is asked now', { maxMicroUsd: 12n }],
  ])('grants an operation no second time when its call is %s', async (_name, over) => {
    known = { ...ROW, ...over };

    await expect(funding.open(job.id, OPEN)).resolves.toEqual({
      granted: false,
      refusal: Refusal.REPEATED,
    });
    expect(reportCharges.hold).not.toHaveBeenCalled();
  });

  it('refuses a model without a price of its own', async () => {
    rates.of.mockResolvedValue(null);

    await expect(funding.open(job.id, OPEN)).resolves.toEqual({
      granted: false,
      refusal: Refusal.NO_PRICE,
    });
  });

  it.each([
    ['of the older price rule', { pricePolicyVersion: 1 }],
    ['without a price rule', { pricePolicyVersion: null }],
    ['still searching', { status: ResearchJobStatus.RUNNING }],
    ['that ended', { status: ResearchJobStatus.COMPLETED }],
    ['its owner is cancelling', { cancelRequested: true }],
  ])('pays nothing for a job %s', async (_name, over) => {
    Object.assign(job, over);

    await expect(funding.open(job.id, OPEN)).resolves.toEqual({
      granted: false,
      refusal: Refusal.NOT_WAITING,
    });
    await expect(funding.terms(job.id, { userId: 'user-1', models: [] })).resolves.toMatchObject({
      waiting: false,
    });
    expect(reportCharges.hold).not.toHaveBeenCalled();
  });

  it("does not know another person's job, and leaves a rule it does not run to a newer image", async () => {
    await expect(funding.open(job.id, { ...OPEN, userId: 'user-2' })).rejects.toMatchObject({
      status: 404,
    });
    policies.list = [1];
    await expect(funding.open(job.id, OPEN)).rejects.toMatchObject({ status: 503 });
    await expect(
      funding.close(job.id, { userId: 'user-1', grantId: 'grant-1', outcome: Outcome.NOT_SENT }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('books the real cost of an answered call at the prices it was granted at', async () => {
    rates.of.mockResolvedValue(modelRates({ outputPerMillionMicroUsd: 999_999 }));

    await expect(
      funding.close(job.id, {
        userId: 'user-1',
        grantId: 'grant-1',
        outcome: Outcome.ANSWERED,
        usage: USAGE,
      }),
    ).resolves.toEqual({ booked: true });

    expect(charges.settle).toHaveBeenCalledWith(job.id, 'report:a1:section-1', 15);
  });

  it('still books when the job ended or the grant ran out meanwhile: the call was made', async () => {
    job.status = ResearchJobStatus.COMPLETED;

    await funding.close(job.id, {
      userId: 'user-1',
      grantId: 'grant-1',
      outcome: Outcome.ANSWERED,
      usage: USAGE,
    });

    expect(charges.settle).toHaveBeenCalledOnce();
  });

  it('gives back a call that was not sent, and keeps the hold of one without usable text', async () => {
    await funding.close(job.id, {
      userId: 'user-1',
      grantId: 'grant-1',
      outcome: Outcome.NOT_SENT,
    });
    expect(charges.release).toHaveBeenCalledWith(job.id, 'report:a1:section-1');

    await funding.close(job.id, {
      userId: 'user-1',
      grantId: 'grant-1',
      outcome: Outcome.UNUSABLE,
      usage: USAGE,
    });
    expect(charges.unknown).toHaveBeenLastCalledWith(job.id, 'report:a1:section-1', 15);

    await funding.close(job.id, {
      userId: 'user-1',
      grantId: 'grant-1',
      outcome: Outcome.UNUSABLE,
    });
    expect(charges.unknown).toHaveBeenLastCalledWith(job.id, 'report:a1:section-1', null);
    expect(charges.settle).not.toHaveBeenCalled();
  });

  it('books what a call the owner stopped had used, and nothing for one that reported no tokens', async () => {
    const stopped = { userId: 'user-1', grantId: 'grant-1', outcome: Outcome.STOPPED_BY_OWNER };

    await funding.close(job.id, { ...stopped, usage: USAGE });
    expect(charges.settle).toHaveBeenCalledWith(job.id, 'report:a1:section-1', 15);
    expect(charges.unknown).not.toHaveBeenCalled();

    await funding.close(job.id, stopped);
    expect(charges.unknown).toHaveBeenCalledWith(job.id, 'report:a1:section-1', null);
    expect(charges.settle).toHaveBeenCalledOnce();
  });

  it('refuses a grant this job never got', async () => {
    reportCharges.find.mockResolvedValue(null);

    await expect(
      funding.close(job.id, { userId: 'user-1', grantId: 'forged', outcome: Outcome.NOT_SENT }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('fails loudly when the booking cannot be written, so the caller sends it again', async () => {
    charges.settle.mockRejectedValue(new Error('database is gone'));

    await expect(
      funding.close(job.id, {
        userId: 'user-1',
        grantId: 'grant-1',
        outcome: Outcome.ANSWERED,
        usage: USAGE,
      }),
    ).rejects.toThrow('database is gone');
  });
});

describe('what chat-service may send', () => {
  it('takes exactly the agreed fields', () => {
    expect(deepReportCallOpenSchema.parse(OPEN)).toEqual(OPEN);
    expect(
      deepReportFundingSchema.parse({ userId: 'u', models: [{ provider: 'P', model: 'm' }] }),
    ).toEqual({
      userId: 'u',
      models: [{ provider: 'P', model: 'm' }],
    });
    const result = { userId: 'u', grantId: 'g', outcome: Outcome.ANSWERED, usage: USAGE };
    expect(deepReportCallResultSchema.parse(result)).toEqual(result);
    const lost = { userId: 'u', operationId: 'a1', outcome: Outcome.NOT_SENT };
    expect(deepReportCallResultSchema.parse(lost)).toEqual(lost);
  });

  it.each([
    ['an amount of its own', { ...OPEN, maxMicroUsd: 1 }],
    ['no operation', { ...OPEN, operationId: '' }],
    ['a negative prompt', { ...OPEN, promptTokens: -1 }],
  ])('refuses a request with %s', (_name, body) => {
    expect(deepReportCallOpenSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    ['neither a grant nor an operation', { outcome: Outcome.NOT_SENT }],
    ['both', { grantId: 'g', operationId: 'a1', outcome: Outcome.NOT_SENT }],
    ['an operation for a call that was made', { operationId: 'a1', outcome: Outcome.UNUSABLE }],
  ])('refuses an end that names %s', (_name, body) => {
    expect(deepReportCallResultSchema.safeParse({ userId: 'u', ...body }).success).toBe(false);
  });

  it('refuses an answered call that does not say what was used, and a cost', () => {
    const base = { userId: 'u', grantId: 'g', outcome: Outcome.ANSWERED };
    expect(deepReportCallResultSchema.safeParse(base).success).toBe(false);
    expect(
      deepReportCallResultSchema.safeParse({ ...base, usage: USAGE, costMicroUsd: 1 }).success,
    ).toBe(false);
  });
});

describe('the part of a budget kept for the report', () => {
  it.each([
    [2, 1000, [], 40, 400],
    [2, 1000, [{ key: 'RIVAL_SEARCH', maxCostMicroUsd: 500 }], 40, 200],
    [2, 1001, [], 33, 330],
    [2, 0, [], 40, 0],
    [2, null, [], 40, 0],
    [1, 1000, [], 40, 0],
    [null, 1000, [], 40, 0],
  ])('rule %s, cap %s, options %j at %i%% keeps %i', (rule, cap, options, percent, expected) => {
    expect(reportReserveOf(rule, cap, options as never, percent)).toBe(expected);
  });
});
