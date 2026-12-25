// Guards the money and allowance matrix that backs the seven public plans.
//
// The catalog lives in JSON because the versioned seeder runs under bare `node`
// in the production image, where the TypeScript sources are not shipped — so
// the seeder and this spec read the SAME file rather than two copies that can
// drift. A typo in a price or a quota is caught here rather than after it has
// been charged to a customer.
//
// The run-once behaviour, the admin-preservation path and the database-level
// single-active-price constraint are proven against a real PostgreSQL instance;
// see docs/04-backend/service-guide-payment.md for that evidence.

import catalogData from '../../../../prisma/seeders/plan-catalog.json';

type CatalogEntry = {
  slug: string;
  isTrial: boolean;
  trialDurationDays: number | null;
  monthlyMinor: number;
  yearlyMinor: number | null;
  dailyTokens: number;
  weeklyTokens: number;
  monthlyTokens: number | null;
  costCeilingMicroUsd: string;
  chatsPerDay: number | null;
  messagesPerDay: number | null;
  modelAccessMode: string;
  allowedCostClasses: string[];
  features: Record<string, { accessMode: string; limit: number | null; window: string }>;
};

const catalog = catalogData.plans as unknown as CatalogEntry[];
const bySlug = (slug: string): CatalogEntry => {
  const found = catalog.find((plan) => plan.slug === slug);
  if (!found) {
    throw new Error(`missing plan ${slug}`);
  }
  return found;
};

describe('plan catalog', () => {
  it('publishes exactly the seven approved plans in display order', () => {
    expect(catalog.map((plan) => plan.slug)).toEqual([
      'free',
      'starter',
      'plus',
      'pro',
      'team',
      'scale',
      'unlimited',
    ]);
  });

  it('prices every plan in integer minor units', () => {
    for (const plan of catalog) {
      expect(Number.isInteger(plan.monthlyMinor)).toBe(true);
      expect(plan.yearlyMinor === null || Number.isInteger(plan.yearlyMinor)).toBe(true);
    }
  });

  it('publishes the approved Free quotas and orchestration labs', () => {
    const free = bySlug('free') as CatalogEntry & {
      workspaces: number;
      contextPacks: number;
      memoryItems: number;
      labs: Record<string, boolean>;
    };

    // ADR-078 corrected these. The old row was incoherent: 300,000 daily against
    // a 20,000 WEEKLY ceiling meant Free's real enforced allowance was $0.02 a
    // week, not the $0.30 the pricing page implied. The widening guard below
    // only covered paid plans, which is exactly how it survived.
    expect(free).toMatchObject({
      dailyTokens: 50_000,
      weeklyTokens: 150_000,
      monthlyTokens: 300_000,
      chatsPerDay: 5,
      messagesPerDay: 250,
      workspaces: 5,
      contextPacks: 10,
      memoryItems: 10,
    });
    expect(Object.values(free.labs).every(Boolean)).toBe(true);
  });

  it.each([
    ['free', 0, null],
    ['starter', 700, 6_720],
    ['plus', 1_500, 14_400],
    ['pro', 2_500, 24_000],
    ['team', 6_000, 57_600],
    ['scale', 12_000, 115_200],
    ['unlimited', 25_000, 240_000],
  ])('prices %s at %d/%s minor units', (slug, monthly, yearly) => {
    const plan = bySlug(slug as string);
    expect(plan.monthlyMinor).toBe(monthly);
    expect(plan.yearlyMinor).toBe(yearly);
  });

  it('prices every yearly plan at twelve months less the 20% default discount (ADR-135)', () => {
    for (const plan of catalog) {
      if (plan.yearlyMinor === null || plan.monthlyMinor === 0) {
        continue;
      }
      expect(plan.yearlyMinor).toBe((plan.monthlyMinor * 12 * 80) / 100);
    }
  });

  // Covers EVERY metered plan, Free included. Restricting this to paid plans is
  // what let Free ship with a weekly ceiling below its own daily one.
  it('keeps daily < weekly < monthly for every metered plan', () => {
    for (const plan of catalog) {
      expect(plan.weeklyTokens).toBeGreaterThan(plan.dailyTokens);
      if (plan.monthlyTokens !== null) {
        expect(plan.monthlyTokens).toBeGreaterThan(plan.weeklyTokens);
      }
    }
  });

  it('raises the allowance monotonically as the price rises', () => {
    const paid = catalog.filter((plan) => plan.monthlyMinor > 0);
    for (let i = 1; i < paid.length; i += 1) {
      expect(paid[i]?.dailyTokens ?? 0).toBeGreaterThan(paid[i - 1]?.dailyTokens ?? 0);
    }
  });

  it('sets a provider-cost ceiling on every plan, including Unlimited', () => {
    // "Unlimited" is unlimited in chats and messages, never in money.
    for (const plan of catalog) {
      expect(BigInt(plan.costCeilingMicroUsd)).toBeGreaterThan(0n);
    }
    expect(BigInt(bySlug('unlimited').costCeilingMicroUsd)).toBe(50_000_000n);
  });

  it('carries the cost ceiling as a string so it widens to BigInt, never a float', () => {
    for (const plan of catalog) {
      expect(typeof plan.costCeilingMicroUsd).toBe('string');
    }
  });

  it('uses null (not 0) where Unlimited genuinely means unlimited', () => {
    // 0 means disabled elsewhere in this system; conflating the two would lock
    // the most expensive plan out of chatting entirely.
    const unlimited = bySlug('unlimited');
    expect(unlimited.chatsPerDay).toBeNull();
    expect(unlimited.messagesPerDay).toBeNull();
    // Chats and messages are genuinely unlimited; premium cloud spend is not,
    // and never was — the plan's own description promises "fair-use on premium
    // cloud". Before ADR-078 that cap lived in a SECOND column
    // (monthlyProviderCostCeilingMicroUsd = 50_000_000) while monthlyTokens said
    // null, so the smaller of two names silently bound. One unit, one number:
    // 50,000,000 weighted tokens IS $50.00, because
    // WEIGHTED_TOKENS_PER_USD === MICRO_USD_PER_USD.
    expect(unlimited.monthlyTokens).toBe(50_000_000);
    expect(unlimited.costCeilingMicroUsd).toBe(String(unlimited.monthlyTokens));
  });

  it('gives Free exactly one lifetime run of each advanced feature', () => {
    const free = bySlug('free');
    for (const feature of ['COMPARE_MODE', 'JUDGE_MODE', 'RESEARCH_MODE', 'CRITIC_REVIEW']) {
      expect(free.features[feature]).toEqual({
        accessMode: 'LIMITED',
        limit: 1,
        window: 'LIFETIME',
      });
    }
  });

  it('enables workspaces on Free within the connection quota', () => {
    expect(bySlug('free').features['WORKSPACES']?.accessMode).toBe('ENABLED');
  });

  it('keeps the dearest models off the low plans: Free and Starter stop at standard, Plus at premium', () => {
    const standardAndBelow = ['FREE', 'CHEAP', 'STANDARD'];
    for (const slug of ['free', 'starter']) {
      expect(bySlug(slug).modelAccessMode).toBe('ALLOW_COST_CLASSES');
      expect(bySlug(slug).allowedCostClasses).toEqual(standardAndBelow);
    }
    expect(bySlug('plus').modelAccessMode).toBe('ALLOW_COST_CLASSES');
    expect(bySlug('plus').allowedCostClasses).toEqual([...standardAndBelow, 'PREMIUM']);
    for (const slug of ['pro', 'team', 'scale', 'unlimited']) {
      expect(bySlug(slug).modelAccessMode).toBe('ALLOW_COST_CLASSES');
      expect(bySlug(slug).allowedCostClasses).toEqual([...standardAndBelow, 'PREMIUM', 'ULTRA']);
    }
  });

  it('declares a LIMITED rule with a positive limit and ENABLED with none', () => {
    for (const plan of catalog) {
      for (const rule of Object.values(plan.features)) {
        if (rule.accessMode === 'LIMITED') {
          expect(rule.limit).toBeGreaterThan(0);
        } else {
          expect(rule.limit).toBeNull();
        }
      }
    }
  });
});

describe('catalog integrity', () => {
  it('gives AI-written files the owner-approved daily limits (ADR-110)', () => {
    const daily = { free: 15, starter: 30, plus: 75, pro: 200 };
    for (const [slug, limit] of Object.entries(daily)) {
      expect(bySlug(slug).features.FILE_GENERATION).toEqual({
        accessMode: 'LIMITED',
        limit,
        window: 'DAY',
      });
    }
    for (const slug of ['team', 'scale', 'unlimited']) {
      expect(bySlug(slug).features.FILE_GENERATION).toMatchObject({ accessMode: 'ENABLED' });
    }
  });

  it('gives plugin tool calls the owner-set daily limits, null only on the top tier', () => {
    const daily = { free: 20, starter: 100, plus: 300, pro: 1000, team: 5000, scale: 5000 };
    for (const [slug, limit] of Object.entries(daily)) {
      expect(bySlug(slug).features.PLUGIN_CALLS).toEqual({
        accessMode: 'LIMITED',
        limit,
        window: 'DAY',
      });
    }
    expect(bySlug('unlimited').features.PLUGIN_CALLS).toEqual({
      accessMode: 'ENABLED',
      limit: null,
      window: 'DAY',
    });
  });

  it('flags only Free as a trial, seeded with 30 days as its default length', () => {
    expect(bySlug('free')).toMatchObject({ isTrial: true, trialDurationDays: 30 });
    for (const plan of catalog.filter((entry) => entry.slug !== 'free')) {
      expect(plan).toMatchObject({ isTrial: false, trialDurationDays: null });
    }
  });
  it('declares every feature key on every plan, so no plan falls through to a default', () => {
    const expected = [
      'COMPARE_MODE',
      'JUDGE_MODE',
      'RESEARCH_MODE',
      'WEB_SEARCH',
      'WEB_FETCH',
      'WEB_EXTRACT',
      'CRITIC_REVIEW',
      'WORKSPACES',
      'MEMORY',
      'CONTEXT_PACKS',
      'FILE_GENERATION',
      'FILE_TRANSFORM',
      'PLUGIN_CALLS',
    ];
    for (const plan of catalog) {
      expect(Object.keys(plan.features).sort()).toEqual([...expected].sort());
    }
  });

  it('has exactly one default plan and it is Free', () => {
    const defaults = catalogData.plans.filter((plan) => plan.isDefault);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]?.slug).toBe('free');
  });

  it('gives every plan a unique slug and display order', () => {
    const slugs = catalog.map((plan) => plan.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const orders = catalogData.plans.map((plan) => plan.displayOrder);
    expect(new Set(orders).size).toBe(orders.length);
  });

  it('uses an explicit model-access mode everywhere — never the legacy fallback', () => {
    // LEGACY_UNRESTRICTED exists only to keep pre-existing installs working
    // through the migration window; a seeded plan must never rely on it.
    for (const plan of catalogData.plans) {
      expect(plan.modelAccessMode).not.toBe('LEGACY_UNRESTRICTED');
    }
  });

  // ADR-078. `WEIGHTED_TOKENS_PER_USD === MICRO_USD_PER_USD`, so these two
  // columns are the same dollar amount under two names. They are allowed to
  // exist separately only while they agree; the moment they diverge, the
  // smaller one silently binds and the UI advertises the larger.
  it('keeps the monthly token quota and the provider-cost ceiling identical', () => {
    for (const plan of catalog) {
      expect(String(plan.monthlyTokens)).toBe(String(plan.costCeilingMicroUsd));
    }
  });

  it('prices QUARTERLY and SEMIANNUAL at exactly 10% off the monthly rate, rounded', async () => {
    const { computeDiscountedIntervalMinor } =
      await import('../../../../prisma/seeders/plan-catalog.seeder.cjs');
    for (const plan of catalog) {
      expect(computeDiscountedIntervalMinor(plan.monthlyMinor, 3)).toBe(
        Math.round(plan.monthlyMinor * 3 * 0.9),
      );
      expect(computeDiscountedIntervalMinor(plan.monthlyMinor, 6)).toBe(
        Math.round(plan.monthlyMinor * 6 * 0.9),
      );
    }
  });
});
