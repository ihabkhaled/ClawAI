// An admin can remove a plan's own daily file number, so the platform default applies. A later catalogue
// version re-runs the seeder and must not write the number back; a plan it creates still gets its number.
import { vi } from 'vitest';

import { prismaDouble } from '../../../src/infrastructure/database/prisma/__tests__/support/prisma-double.helper';
const planCatalog = require('../plan-catalog.seeder.cjs');

const rulesWrittenFor = async (
  existingSlugs: readonly string[],
  storedRules = 10,
): Promise<string[]> => {
  const createMany = vi.fn<(args: { data: { planId: string; feature: string }[] }) => unknown>();
  const planFeatureRule = {
    createMany,
    count: async ({ where }: { where: { planId: string } }) =>
      existingSlugs.includes(where.planId) ? storedRules : 0,
  };
  const plan = {
    findUnique: async ({ where }: { where: { slug: string } }) =>
      existingSlugs.includes(where.slug)
        ? { id: where.slug, slug: where.slug, modelAccessMode: 'ALLOW_LIST', weeklyTokenQuota: 1 }
        : null,
    create: async ({ data }: { data: { slug: string } }) => ({ id: data.slug }),
    update: vi.fn(),
  };
  const prices = { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), upsert: vi.fn() };
  await planCatalog.run(
    prismaDouble({
      plan,
      planFeatureRule,
      planPriceVersion: prices,
      planModelAccess: { count: async () => 1 },
      userPlanAssignment: { updateMany: async () => ({ count: 0 }) },
    }),
  );
  return createMany.mock.calls.flatMap(([{ data }]) =>
    data.map((rule) => `${rule.planId}:${rule.feature}`),
  );
};

describe('a re-run of the plan catalogue', () => {
  it('leaves the file numbers of a plan that exists alone, and still fills its other rules', async () => {
    const written = await rulesWrittenFor(['pro']);

    expect(written).not.toContain('pro:FILE_TRANSFORM');
    expect(written).not.toContain('pro:FILE_GENERATION');
    expect(written).toContain('pro:COMPARE_MODE');
  });

  it.each([
    ['it creates', []],
    ['whose first run stopped before its rules', ['pro']],
  ])('gives a plan %s its file numbers', async (_name, existing) => {
    const written = await rulesWrittenFor(existing, 0);

    expect(written).toEqual(expect.arrayContaining(['pro:FILE_TRANSFORM', 'pro:FILE_GENERATION']));
  });
});
