import { type CachedSettingsReader } from '@claw/shared-settings';

import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type TokenLedgerRepository } from '../../repositories/token-ledger.repository';
import { WeightedUsageRepository } from '../../repositories/weighted-usage.repository';
import { QuotaService } from '../quota.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/**
 * REQ-QUOTA-001: the month's real provider cost is a limit of its own. The real service and repository run
 * against an in-memory table that applies the `where` they send, so what is counted is what is asserted.
 */

type Row = {
  userId: string;
  monthKey: string;
  isPayg: boolean;
  isFreeAllowance: boolean;
  actualCostMicroUsd: bigint | null;
  estimatedCostMicroUsd: bigint;
  state: string;
};

const NOW = new Date('2026-12-24T12:00:00Z');
const CEILING = 300_000n;

function row(cost: bigint | null, overrides: Partial<Row> = {}): Row {
  return {
    userId: 'u1',
    monthKey: '2026-12',
    isPayg: false,
    isFreeAllowance: false,
    actualCostMicroUsd: cost,
    estimatedCostMicroUsd: 0n,
    state: 'FINALIZED',
    ...overrides,
  };
}

/** The part of Prisma's `where` the sum uses: equal fields, and one `OR` of them. */
function matches(entry: Row, where: Partial<Row> & { OR?: Partial<Row>[] }): boolean {
  const { OR, ...fields } = where;
  return (
    Object.entries(fields).every(([field, value]) => entry[field as keyof Row] === value) &&
    (OR === undefined || OR.some((branch) => matches(entry, branch)))
  );
}

function build(rows: Row[]): { service: QuotaService; aggregate: ReturnType<typeof vi.fn> } {
  type Args = {
    _sum: Record<string, boolean>;
    where: Partial<Row> & { OR?: Partial<Row>[] };
  };
  const aggregate = vi.fn(async (args: Args) => {
    const matched = rows.filter((entry) => matches(entry, args.where));
    const sums = Object.keys(args._sum).map((column) => {
      const costs = matched.flatMap((entry) => {
        const cost = entry[column as 'actualCostMicroUsd' | 'estimatedCostMicroUsd'];
        return cost === null ? [] : [cost];
      });
      return [column, costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0n)];
    });
    return { _sum: Object.fromEntries(sums) as Record<string, bigint | null> };
  });
  const repository = new WeightedUsageRepository(
    prismaDouble({
      weightedUsageRecord: { aggregate },
      // No paid subscription: the calendar month.
      userPlanAssignment: { findFirst: vi.fn(async () => null) },
    }),
  );
  const service = new QuotaService(
    {} as RedisService,
    {} as TokenLedgerRepository,
    repository,
    {} as CachedSettingsReader,
  );
  return { service, aggregate };
}

describe('monthly provider cost limit', () => {
  it.each([
    ['under', 299_999n, false],
    ['exactly at', 300_000n, true],
    ['over', 300_001n, true],
  ])('%s the ceiling', async (_name, spent, reached) => {
    const { service } = build([row(spent)]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(reached);
  });

  it('adds up the calls of the month', async () => {
    const { service } = build([row(100_000n), row(100_000n), row(100_000n)]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(true);
  });

  it('has no money limit with a null ceiling, and reads nothing', async () => {
    const { service, aggregate } = build([row(999_999_999n)]);
    await expect(service.isProviderCostReached('u1', null, NOW)).resolves.toBe(false);
    expect(aggregate).not.toHaveBeenCalled();
  });

  it('is blocked with a ceiling of 0, before anything was spent', async () => {
    const { service } = build([]);
    await expect(service.isProviderCostReached('u1', 0n, NOW)).resolves.toBe(true);
  });

  it('counts an unknown cost as zero money', async () => {
    const { service } = build([row(null), row(null)]);
    await expect(service.isProviderCostReached('u1', 1n, NOW)).resolves.toBe(false);
  });

  it('does not count usage paid from the user own credit', async () => {
    const { service } = build([row(5_000_000n, { isPayg: true }), row(1n)]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(false);
  });

  it('counts a platform-paid call that is still running, or was never settled, at its expected cost', async () => {
    const open = { state: 'RESERVED', estimatedCostMicroUsd: 150_000n };
    const { service } = build([row(null, open), row(null, open)]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(true);
  });

  it('counts the settled cost only once a call is settled, and nothing for a released one', async () => {
    const { service } = build([
      row(1n, { estimatedCostMicroUsd: CEILING }),
      row(null, { state: 'RELEASED', estimatedCostMicroUsd: CEILING }),
    ]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(false);
  });

  it('does not count an open credit hold, which the wallet holds', async () => {
    const { service } = build([
      row(null, { isPayg: true, state: 'RESERVED', estimatedCostMicroUsd: CEILING }),
    ]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(false);
  });

  it('follows a limit an administrator raises or lowers, and a plan change, at once', async () => {
    const { service } = build([row(CEILING)]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(true);
    await expect(service.isProviderCostReached('u1', CEILING * 2n, NOW)).resolves.toBe(false);
    await expect(service.isProviderCostReached('u1', CEILING / 2n, NOW)).resolves.toBe(true);
  });

  it('counts a free request on a credit connector, which the platform paid', async () => {
    // Stored exactly as the credit hold stores it: on the metered path, flagged as free.
    const { service } = build([row(CEILING, { isPayg: true, isFreeAllowance: true })]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(true);
  });

  it('does not count another user', async () => {
    const { service } = build([row(5_000_000n, { userId: 'u2' })]);
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).resolves.toBe(false);
  });

  it('starts again with the next UTC month', async () => {
    const { service } = build([row(5_000_000n)]);
    await expect(
      service.isProviderCostReached('u1', CEILING, new Date('2026-12-31T23:59:59Z')),
    ).resolves.toBe(true);
    await expect(
      service.isProviderCostReached('u1', CEILING, new Date('2027-01-01T00:00:00Z')),
    ).resolves.toBe(false);
  });

  it('gives concurrent requests the same answer, and each sees what has settled', async () => {
    const rows = [row(299_999n)];
    const { service } = build(rows);
    const before = await Promise.all(
      Array.from({ length: 5 }, () => service.isProviderCostReached('u1', CEILING, NOW)),
    );
    expect(before).toEqual([false, false, false, false, false]);

    rows.push(row(10n));
    const after = await Promise.all(
      Array.from({ length: 5 }, () => service.isProviderCostReached('u1', CEILING, NOW)),
    );
    expect(after).toEqual([true, true, true, true, true]);
  });

  it('fails closed when the usage cannot be read', async () => {
    const { service, aggregate } = build([]);
    aggregate.mockRejectedValueOnce(new Error('database away'));
    await expect(service.isProviderCostReached('u1', CEILING, NOW)).rejects.toThrow(
      'database away',
    );
  });
});
