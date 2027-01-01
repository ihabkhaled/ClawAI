const planCatalog = require('../plan-catalog.seeder.cjs');

// Owner decision 2026-10-07: Threads is open to Free, Starter and Plus.

type Rule = { accessMode: string; limit: number | null; window: string };
type Definition = { slug: string; features?: Record<string, Rule> };

const catalog: Definition[] = planCatalog.PLAN_CATALOG;

describe('threads plan access', () => {
  it.each(['free', 'starter', 'plus'])('opens the three Threads features to %s', (slug) => {
    const plan = catalog.find((entry) => entry.slug === slug);
    for (const feature of ['RESEARCH_MODE', 'JUDGE_MODE', 'CRITIC_REVIEW']) {
      expect(['ENABLED', 'LIMITED']).toContain(plan?.features?.[feature]?.accessMode);
    }
  });

  it.each([
    ['free', 1, 'LIFETIME'],
    ['starter', 2, 'MONTH'],
    ['plus', 10, 'MONTH'],
  ])('the catalog gives %s %i reviews per %s', (slug, limit, window) => {
    const plan = catalog.find((entry) => entry.slug === slug);
    const research = plan?.features?.['RESEARCH_MODE'];
    expect(research).toMatchObject({ accessMode: 'LIMITED', limit, window });
  });
});
