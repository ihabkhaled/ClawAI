// A plan's model list at its largest, through the REAL service and repository on a REAL PostgreSQL: the
// replace is one transaction, and a failed one keeps the old rows. Opt-in: PLAN_MODEL_ACCESS_PG=1 starts
// two throwaway containers and removes them again (or uses the throwaway DEEP_RESEARCH_MATRIX_PG_URL and
// _REDIS_URL).
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PlanModelAccessMode } from '../../../../generated/prisma';
import {
  dockerAvailable,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { PLAN_MODEL_ACCESS_MAX_ROWS } from '../../constants/plan-model-access.constants';
import { PlansRepository } from '../../repositories/plans.repository';
import { PlansService } from '../plans.service';

const ENABLED = process.env['PLAN_MODEL_ACCESS_PG'] === '1' && dockerAvailable();

const rows = (vendor: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    provider: 'OPENROUTER',
    model: `${vendor}/model-${String(index)}`,
    isAllowed: true,
    allowAsPrimary: true,
    allowAsFallback: true,
    allowAsJudge: false,
    allowInCompare: true,
    dailyTokenLimitOverride: null,
  }));

describe.skipIf(!ENABLED)('plan model access at its largest, on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let service: PlansService;
  let planId: string;

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    const exposed = { findExposed: async <T>(pairs: T): Promise<T> => Promise.resolve(pairs) };
    service = new PlansService(
      new PlansRepository(stack.prisma as never),
      exposed as never,
      { publish: vi.fn(async () => Promise.resolve()) } as never,
      {} as never,
      {} as never,
    );
    planId = requireRow(
      await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).first(),
      'Plan',
    ).id;
  }, 300_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  const save = (models: ReturnType<typeof rows>) =>
    service.setModelAccess(planId, {
      models,
      modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
      allowedCostClasses: [],
    });

  const stored = async (vendor: string): Promise<number> => {
    const { total } = await stack.prisma.orm.public.PlanModelAccess.where({ planId })
      .where((row) => row.model.like(`${vendor}/%`))
      .aggregate((agg) => ({ total: agg.count() }));
    return total;
  };

  it('saves the longest list, then replaces it with another one', async () => {
    const first = await save(rows('first', PLAN_MODEL_ACCESS_MAX_ROWS));
    expect(first.modelAccess).toHaveLength(PLAN_MODEL_ACCESS_MAX_ROWS);

    await save(rows('second', PLAN_MODEL_ACCESS_MAX_ROWS));

    expect(await stored('second')).toBe(PLAN_MODEL_ACCESS_MAX_ROWS);
    expect(await stored('first')).toBe(0);
  }, 60_000);

  it('keeps the old list when the last row cannot be written', async () => {
    await save(rows('kept', 3_000));
    const broken = rows('broken', 3_000);
    // PostgreSQL refuses a NUL byte, so the write fails after the delete already ran.
    broken[2_999] = { ...broken[0]!, model: 'broken/\u0000' };

    await expect(save(broken)).rejects.toThrow();

    expect(await stored('kept')).toBe(3_000);
    expect(await stored('broken')).toBe(0);
  }, 60_000);
});
