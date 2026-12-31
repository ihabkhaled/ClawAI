// REQ-PRICE-001: a fresh install gives 40% of the monthly price as credit and limits platform cost to 20%.
// ADR-209 (50%) is history: its seeder still moves an install left at the column default and is checked
// below. An existing install gets 40% and 20% from the admin API, not from the catalog.
import { createRequire } from 'node:module';
import { vi } from 'vitest';

import catalogData from '../../../../prisma/seeders/plan-catalog.json';
import { creditFromPayment } from '../../credit/utilities/credit-conversion.utility';
import { MIGRATION_SQL } from './support/baseline-sql.helper';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type CatalogEntry = {
  slug: string;
  monthlyMinor: number;
  paygCreditPercentBps: number;
  costLimitPercentBps?: number;
};

const catalog = catalogData.plans as CatalogEntry[];
const PAID_SLUGS = ['starter', 'plus', 'pro', 'team', 'scale', 'unlimited'];
const FIFTY_PERCENT_BPS = 5000;
const CREDIT_BPS = 4000;
const COST_LIMIT_BPS = 2000;
// The credit in micro-USD each plan grants a month at its catalog price (1 cent = 10,000).
const EXPECTED_CREDIT_MICRO_USD: Record<string, bigint> = {
  free: 0n,
  starter: 2_800_000n,
  plus: 6_000_000n,
  pro: 10_000_000n,
  team: 24_000_000n,
  scale: 48_000_000n,
  unlimited: 100_000_000n,
};

describe('monthly connector credit and money limit are shares of the price', () => {
  it.each(PAID_SLUGS)('catalog: %s gives 40% in credit and limits cost to 20%', (slug) => {
    const plan = catalog.find((entry) => entry.slug === slug);
    expect(plan?.paygCreditPercentBps).toBe(CREDIT_BPS);
    expect(plan?.costLimitPercentBps).toBe(COST_LIMIT_BPS);
  });

  it('catalog: grants each plan 40% of its monthly price in credit', () => {
    for (const plan of catalog) {
      expect(creditFromPayment(plan.monthlyMinor, plan.paygCreditPercentBps)).toBe(
        EXPECTED_CREDIT_MICRO_USD[plan.slug],
      );
    }
  });

  it('catalog: Free is unchanged and still grants $0 because its price is $0', () => {
    const free = catalog.find((entry) => entry.slug === 'free');
    expect(free?.monthlyMinor).toBe(0);
    expect(creditFromPayment(free?.monthlyMinor ?? 0, free?.paygCreditPercentBps ?? 0)).toBe(0n);
  });

  it('the per-plan seeder for existing installs carries the same 50% for paid plans', () => {
    const { payload } = createRequire(__filename)(
      '../../../../prisma/seeders/plan-payg-percent.seeder.cjs',
    ) as { payload: unknown };
    const byslug = new Map(
      (payload as { slug: string; bps: number }[]).map((p) => [p.slug, p.bps]),
    );
    for (const slug of PAID_SLUGS) {
      expect(byslug.get(slug)).toBe(FIFTY_PERCENT_BPS);
    }
  });

  describe('the 50% seeder against existing rows', () => {
    const seeder = (): {
      run: (db: unknown, percents: unknown) => Promise<unknown>;
      payload: { slug: string; bps: number }[];
    } =>
      createRequire(__filename)('../../../../prisma/seeders/plan-payg-percent.seeder.cjs') as never;

    const writes = async (): Promise<
      { where: Record<string, unknown>; data: Record<string, unknown> }[]
    > => {
      const updateMany = vi.fn().mockResolvedValue({ count: 1 });
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      await seeder().run(prismaDouble({ plan: { updateMany } }), seeder().payload);
      return updateMany.mock.calls.map((call) => call[0]);
    };

    it('moves only rows still at the column default, so an edited rate survives', async () => {
      expect(MIGRATION_SQL).toContain('"payg_credit_percent_bps" int4 DEFAULT 3000 NOT NULL');
      for (const write of await writes()) {
        expect(write.where['paygCreditPercentBps']).toBe(3000);
      }
    });

    it('names exactly the paid slugs for the 50% rate and never Free', async () => {
      const named = (await writes())
        .filter((write) => write.data['paygCreditPercentBps'] === FIFTY_PERCENT_BPS)
        .map((write) => write.where['slug'])
        .sort();
      expect(named).toEqual([...PAID_SLUGS].sort());
    });

    it('is idempotent: the guard value can never equal the rate it writes to a paid plan', async () => {
      for (const write of await writes()) {
        if (write.where['slug'] !== 'free') {
          expect(write.data['paygCreditPercentBps']).not.toBe(write.where['paygCreditPercentBps']);
        }
      }
    });
  });
});
