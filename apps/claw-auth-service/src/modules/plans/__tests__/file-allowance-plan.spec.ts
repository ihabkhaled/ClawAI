import { PlanFeatureAccessMode, PlanFeatureKey } from '../../../generated/prisma';
import { planFilesPerDaySchema } from '../dto/plan-file-allowance.dto';
import { createPlanSchema } from '../dto/create-plan.dto';
import { updatePlanSchema } from '../dto/update-plan.dto';
import { PlansRepository } from '../repositories/plans.repository';
import {
  splitFileAllowance,
  toFileAllowanceFields,
} from '../utilities/file-allowance-rule.utility';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('plan file allowance', () => {
  it('keeps the two caps out of the plan row and turns them into daily rules', () => {
    const { data, rules } = splitFileAllowance({
      name: 'Custom',
      maxFileGenerationsPerDay: null,
      maxFileTransformsPerDay: 150,
    });

    expect(data).toEqual({ name: 'Custom' });
    expect(rules).toEqual([
      {
        feature: PlanFeatureKey.FILE_GENERATION,
        rule: { accessMode: PlanFeatureAccessMode.ENABLED, limit: null, window: 'DAY' },
      },
      {
        feature: PlanFeatureKey.FILE_TRANSFORM,
        rule: { accessMode: PlanFeatureAccessMode.LIMITED, limit: 150, window: 'DAY' },
      },
    ]);
  });

  it('writes no rule for an omitted cap', () => {
    expect(splitFileAllowance({}).rules).toEqual([]);
  });

  it('DEFAULT removes the rule of that cap alone, so the platform default applies again', async () => {
    const tx = {
      $queryRaw: vi.fn().mockReturnValue('l'),
      plan: { update: vi.fn().mockResolvedValue({ id: 'p1', maxPluginCallsPerDay: null }) },
      planFeatureRule: { upsert: vi.fn(), deleteMany: vi.fn() },
    };
    const repository = new PlansRepository(
      prismaDouble({
        $transaction: async (run: (client: typeof tx) => Promise<void>) => run(tx),
        plan: { findUnique: vi.fn().mockResolvedValue({ id: 'p1' }) },
      }),
    );
    const dto = updatePlanSchema.parse({
      name: 'Custom',
      maxFileTransformsPerDay: 'DEFAULT',
      maxFileGenerationsPerDay: 9,
    });

    await repository.update('p1', dto);

    expect(tx.plan.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { name: 'Custom' } });
    expect(tx.planFeatureRule.deleteMany.mock.calls).toEqual([
      [{ where: { planId: 'p1', feature: PlanFeatureKey.FILE_TRANSFORM } }],
    ]);
    expect(tx.planFeatureRule.upsert).toHaveBeenCalledTimes(1);
    expect(tx.planFeatureRule.upsert.mock.calls[0]?.[0].create).toMatchObject({
      feature: PlanFeatureKey.FILE_GENERATION,
      limit: 9,
    });
  });

  it('takes no other word, and none on create, where omitting the field already means the default', () => {
    expect(updatePlanSchema.safeParse({ maxFileTransformsPerDay: 'default' }).success).toBe(false);
    expect(createPlanSchema.shape.maxFileTransformsPerDay.safeParse('DEFAULT').success).toBe(false);
  });

  it('reads the caps back, and leaves a plan without rules silent', () => {
    const rule = (feature: PlanFeatureKey, accessMode: string, limit: number | null) =>
      ({ feature, accessMode, limit }) as never;

    expect(
      toFileAllowanceFields([
        rule(PlanFeatureKey.FILE_GENERATION, 'DISABLED', null),
        rule(PlanFeatureKey.FILE_TRANSFORM, 'LIMITED', 20),
      ]),
    ).toEqual({ maxFileGenerationsPerDay: 0, maxFileTransformsPerDay: 20 });
    expect(toFileAllowanceFields([])).toEqual({});
    expect(toFileAllowanceFields(undefined)).toEqual({});
  });

  it.each([-1, 1.5, 100_001, '20', Number.NaN])('the API refuses %s', (bad) => {
    expect(planFilesPerDaySchema.safeParse(bad).success).toBe(false);
  });
});
