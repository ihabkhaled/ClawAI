import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { createMemoryQuotaRedis } from '../../__tests__/support/memory-quota-redis.helper';
import { QuotaService } from '../quota.service';

/** REQ-QUOTA-001: the token hold of a long job (`internal/quota/reserve`) obeys the money limit too. */

const DAILY = 50_000;
const CEILING = 300_000n;

function build(spentMicroUsd: bigint) {
  const redis = createMemoryQuotaRedis();
  const client = redis.client as unknown as { get: (key: string) => Promise<string | null> };
  const usage = { sumPlatformCostMicroUsd: vi.fn().mockResolvedValue(spentMicroUsd) };
  const service = new QuotaService(
    { getClient: () => client, get: async (key: string) => client.get(key) } as never,
    { addUsage: vi.fn() } as never,
    usage as never,
    createDefaultSettingsReader(),
  );
  const dayUsed = async (): Promise<number> =>
    (await service.getSnapshot('u1', { daily: DAILY, weekly: null, monthly: null })).used;
  return { service, usage, dayUsed };
}

const limits = { dailyLimit: DAILY, providerCostCeilingMicroUsd: CEILING };

describe('the job token hold and the monthly provider cost limit', () => {
  it('holds under the ceiling', async () => {
    const { service, dayUsed } = build(299_999n);
    await expect(service.reserveForJob('u1', limits, 1_000, 'job-1')).resolves.toMatchObject({
      ok: true,
      estimate: 1_000,
    });
    await expect(dayUsed()).resolves.toBe(1_000);
  });

  // The refusal has the shape every caller already reads; no new reason is introduced.
  it.each([
    ['named', 'job-1'],
    ['unnamed', undefined],
  ])('refuses a %s hold at the ceiling and counts nothing', async (_name, holdId) => {
    const { service, dayUsed } = build(300_000n);
    await expect(service.reserveForJob('u1', limits, 1_000, holdId)).resolves.toMatchObject({
      ok: false,
      reason: 'QUOTA_EXCEEDED',
      providerCostReached: true,
      snapshot: { dailyLimit: DAILY, used: 0 },
    });
    await expect(dayUsed()).resolves.toBe(0);
  });

  // Callers tell the two refusals apart by this one field (w2-limit-jobs).
  it('does not mark a used-up day as the money limit', async () => {
    const { service } = build(0n);
    const answer = await service.reserveForJob('u1', limits, DAILY + 1, 'job-1');
    expect(answer).toMatchObject({ ok: false, reason: 'QUOTA_EXCEEDED' });
    expect(answer).not.toHaveProperty('providerCostReached');
  });

  it('answers a retry of a hold already taken, though the ceiling was reached since', async () => {
    const { service, usage, dayUsed } = build(0n);
    await service.reserveForJob('u1', limits, 1_000, 'job-1');
    usage.sumPlatformCostMicroUsd.mockResolvedValue(CEILING);

    await expect(service.reserveForJob('u1', limits, 1_000, 'job-1')).resolves.toMatchObject({
      ok: true,
      reservationId: 'job-1',
    });
    await expect(dayUsed()).resolves.toBe(1_000);
  });

  it('has no money limit with a null ceiling', async () => {
    const { service, usage } = build(999_999_999n);
    await expect(
      service.reserveForJob(
        'u1',
        { dailyLimit: DAILY, providerCostCeilingMicroUsd: null },
        1_000,
        'job-1',
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(usage.sumPlatformCostMicroUsd).not.toHaveBeenCalled();
  });

  it('takes no hold when the usage cannot be read', async () => {
    const { service, usage, dayUsed } = build(0n);
    usage.sumPlatformCostMicroUsd.mockRejectedValue(new Error('database away'));
    await expect(service.reserveForJob('u1', limits, 1_000, 'job-1')).rejects.toThrow(
      'database away',
    );
    await expect(dayUsed()).resolves.toBe(0);
  });
});

describe('the job token hold with bought credit past the day', () => {
  const paid = { ...limits, boughtCreditContinues: true };

  it('holds past the day, and the day keeps counting', async () => {
    const { service, dayUsed } = build(0n);
    await service.reserveForJob('u1', limits, DAILY, 'job-1');

    await expect(service.reserveForJob('u1', paid, 1_000, 'job-2')).resolves.toMatchObject({
      ok: true,
    });
    await expect(dayUsed()).resolves.toBe(DAILY + 1_000);
  });

  it('refuses it without bought credit', async () => {
    const { service } = build(0n);
    await service.reserveForJob('u1', limits, DAILY, 'job-1');

    await expect(service.reserveForJob('u1', limits, 1_000, 'job-2')).resolves.toMatchObject({
      ok: false,
    });
  });

  it('takes a hold larger than what is left of the day', async () => {
    const { service } = build(0n);
    await service.reserveForJob('u1', limits, DAILY - 10, 'job-1');

    await expect(service.reserveForJob('u1', paid, 1_000, 'job-2')).resolves.toMatchObject({
      ok: true,
    });
  });

  it('refuses the next step of a job once the bought credit is spent', async () => {
    const { service } = build(0n);
    await service.reserveForJob('u1', limits, DAILY, 'job-1');
    await service.reserveForJob('u1', paid, 1_000, 'job-2');

    await expect(service.reserveForJob('u1', limits, 1_000, 'job-3')).resolves.toMatchObject({
      ok: false,
    });
  });
});
