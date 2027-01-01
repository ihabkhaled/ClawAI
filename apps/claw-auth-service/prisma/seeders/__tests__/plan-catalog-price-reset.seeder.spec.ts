import { prismaDouble } from '../../../src/infrastructure/database/prisma/__tests__/support/prisma-double.helper';
const planCatalogSeeder = require('../plan-catalog.seeder.cjs');

// Production, Team plan: a catalog version bump found a priced plan whose daily quota equalled the pre-billing
// figure, and wrote the catalog's price and quotas over it. The price on sale stayed, so the two disagreed.
const PRICED_TEAM = {
  id: 'plan-team',
  slug: 'team',
  dailyTokenQuota: 5_000_000,
  weeklyTokenQuota: 35_000_000,
  allowJudgeMode: true,
  allowResearchMode: true,
  modelAccessMode: 'ALLOW_COST_CLASSES',
  allowedCostClasses: ['CHEAP'],
};

function fakePrisma(hasMonthlyPrice: boolean) {
  const updates: { where: { id: string }; data: Record<string, unknown> }[] = [];
  const prisma = {
    plan: {
      findUnique: async ({ where }: { where: { slug: string } }) =>
        where.slug === 'team' ? PRICED_TEAM : null,
      create: async ({ data }: { data: { slug: string } }) => ({ id: `plan-${data.slug}` }),
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push(args);
      },
    },
    planPriceVersion: {
      findUnique: async ({ where }: { where: { activeKey: string } }) =>
        hasMonthlyPrice && where.activeKey.startsWith('plan-team:') ? { id: 'price' } : null,
      create: async () => ({}),
    },
    planFeatureRule: { count: async () => 1, createMany: async () => ({ count: 1 }) },
    userPlanAssignment: { updateMany: async () => ({ count: 0 }) },
  };
  return { prisma: prismaDouble(prisma), updates };
}

describe('plan-catalog on a plan that already has a price', () => {
  it('writes no price and no quota over it, even when its quota equals the old seed figure', async () => {
    const { prisma, updates } = fakePrisma(true);

    const report = await planCatalogSeeder.run(prisma);

    expect(report.preserved).toContain('team');
    expect(updates).toHaveLength(1);
    const written = updates[0]?.data ?? {};
    expect(written).not.toHaveProperty('priceMonthly');
    expect(written).not.toHaveProperty('priceYearly');
    expect(written).not.toHaveProperty('dailyTokenQuota');
    expect(written['weeklyTokenQuota']).toBe(35_000_000);
  });

  it('still brings a pre-billing row with no price forward', async () => {
    const { prisma, updates } = fakePrisma(false);

    const report = await planCatalogSeeder.run(prisma);

    expect(report.upgraded).toContain('team');
    expect(Number(updates[0]?.data['priceMonthly'])).toBe(60);
  });
});
