import { vi } from 'vitest';

import { USAGE_SUMS_SQL } from '../../constants/admin-usage-analytics.constants';
import {
  EXPLORER_GROUP_SORT_SQL,
  EXPLORER_ROW_SORT_SQL,
  EXPLORER_SUMS_SQL,
} from '../../constants/admin-usage-explorer.constants';
import { OBS_SORT_SQL, OBS_SUMS_SQL } from '../../constants/admin-observability.constants';
import { UsageAttributionRepository } from '../../../usage-attribution/repositories/usage-attribution.repository';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { WeightedUsageState } from '../../../../generated/prisma';

/**
 * One usage row per metered call (shared-meter plan M1.4) means the credit
 * hold's row is now the ONLY row of that call. It stores disjoint slices: the
 * input column holds the fresh prompt only (no cached, no cache write) and the
 * output column the visible reply only (no reasoning). The two views that show
 * just "input" and "output" must add the slices back, or those tokens would
 * vanish from statistics. An unmetered row has zero slices, so the same sum is
 * right for both kinds.
 */
describe('usage statistics add every token slice back', () => {
  const sql = USAGE_SUMS_SQL.strings.join(' ').replaceAll(/\s+/gu, ' ');

  it('admin usage analytics: input is the whole prompt', () => {
    expect(sql).toContain(
      'SUM(raw_input_tokens + raw_cached_tokens + raw_cache_write_tokens), 0)::bigint AS input_tokens',
    );
  });

  it('admin usage analytics: output is the whole reply', () => {
    expect(sql).toContain(
      'SUM(raw_output_tokens + raw_reasoning_tokens), 0)::bigint AS output_tokens',
    );
  });

  it('user and organization attribution: both are whole', async () => {
    const groupBy = vi.fn().mockResolvedValue([
      {
        workflow: 'chat',
        _count: { _all: 1 },
        _sum: {
          weightedTokens: 900,
          rawInputTokens: 100,
          rawCachedTokens: 700,
          rawCacheWriteTokens: 50,
          rawOutputTokens: 40,
          rawReasoningTokens: 60,
        },
      },
    ]);
    const repo = new UsageAttributionRepository({
      weightedUsageRecord: { groupBy },
    } as unknown as PrismaService);

    const rows = await repo.sumByWorkflow(['u1'], { from: new Date(0), to: new Date() });

    expect(rows[0]).toMatchObject({ requests: 1, inputTokens: 850, outputTokens: 100 });
    expect(groupBy.mock.calls[0]?.[0]._sum).toMatchObject({
      rawCachedTokens: true,
      rawCacheWriteTokens: true,
      rawReasoningTokens: true,
    });
  });
});

describe('the usage explorer and observability pages count the same whole tokens', () => {
  // Prisma flattens nested fragments, so the strings are the whole statement.
  const text = (fragment: { strings: readonly string[] }): string =>
    fragment.strings.join(' ').replaceAll(/\s+/gu, ' ');
  const wholeInput = 'w.raw_input_tokens + w.raw_cached_tokens + w.raw_cache_write_tokens';
  const wholeOutput = 'w.raw_output_tokens + w.raw_reasoning_tokens';

  it.each([
    ['explorer', EXPLORER_SUMS_SQL],
    ['observability', OBS_SUMS_SQL],
  ])('%s sums: input and output are whole, and the slices stay readable', (_name, sql) => {
    const rendered = text(sql);

    expect(rendered).toContain(`SUM((${wholeInput})), 0)::bigint AS input_tokens`);
    expect(rendered).toContain(`SUM((${wholeOutput})), 0)::bigint AS output_tokens`);
    expect(rendered).toContain('AS cached_tokens');
    expect(rendered).toContain('AS cache_write_tokens');
    expect(rendered).toContain('AS reasoning_tokens');
  });

  it.each([
    ['explorer group sort', EXPLORER_GROUP_SORT_SQL['tokens']],
    ['explorer row sort', EXPLORER_ROW_SORT_SQL['tokens']],
    ['observability tokens sort', OBS_SORT_SQL['tokens']],
  ])('%s orders by the whole count', (_name, sql) => {
    const rendered = text(sql as never);

    expect(rendered).toContain(wholeInput);
    expect(rendered).toContain(wholeOutput);
  });
});

describe('WeightedUsageRepository.countSettledHolds', () => {
  it('counts only FINALIZED credit or free-allowance rows of this user', async () => {
    const count = vi.fn().mockResolvedValue(2);
    const repo = new WeightedUsageRepository({
      weightedUsageRecord: { count },
    } as unknown as PrismaService);

    await expect(repo.countSettledHolds('u1', ['a', 'b'])).resolves.toBe(2);

    expect(count).toHaveBeenCalledWith({
      where: {
        userId: 'u1',
        reservationId: { in: ['a', 'b'] },
        state: WeightedUsageState.FINALIZED,
        OR: [{ isPayg: true }, { isFreeAllowance: true }],
      },
    });
  });
});
