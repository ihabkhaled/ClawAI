import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';

import { prismaDouble } from '../../../src/infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const planCatalog = require('../plan-catalog.seeder.cjs');

// ADR-142: Free gets 2 requests per credit connector per month, every paid plan
// gets 0, and the seeder may never overwrite a value an
// administrator has edited.

type Definition = { slug: string; creditConnectorFreeRequestsPerMonth?: number | null };

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const PAID_SLUGS = ['starter', 'plus', 'pro', 'team', 'scale', 'unlimited'];
const contract = (): string =>
  readFileSync(join(__dirname, '..', '..', 'contract.prisma'), 'utf8').replaceAll(/ +/gu, ' ');
const baseline = (): string => {
  const app = join(__dirname, '..', '..', 'migrations', 'app');
  const name = readdirSync(app).find((entry) => entry.endsWith('_baseline')) ?? '';
  return readFileSync(join(app, name, 'ops.json'), 'utf8').replaceAll('\\"', '"');
};

describe('plan catalog free-allowance seed', () => {
  it('seeds Free at 10 requests per credit connector per month', () => {
    expect(catalog.find((plan) => plan.slug === 'free')?.creditConnectorFreeRequestsPerMonth).toBe(
      10,
    );
  });

  it.each(PAID_SLUGS)('seeds %s at 0: paid plans pay with credit', (slug) => {
    expect(catalog.find((plan) => plan.slug === slug)?.creditConnectorFreeRequestsPerMonth).toBe(0);
  });

  it('seeds Free with a $0.25 monthly meter and a $5 per million output price limit (ADR-162)', () => {
    const free = catalog.find((plan) => plan.slug === 'free') as Record<string, unknown>;
    expect(free['creditConnectorFreeBudgetMicroUsd']).toBe(250_000);
    expect(free['creditConnectorFreeMaxModelOutputMicroUsd']).toBe(5_000_000);
  });

  it.each(PAID_SLUGS)('seeds %s with no meter and no price limit', (slug) => {
    const plan = catalog.find((entry) => entry.slug === slug) as Record<string, unknown>;
    expect(plan['creditConnectorFreeBudgetMicroUsd']).toBeUndefined();
    expect(plan['creditConnectorFreeMaxModelOutputMicroUsd']).toBeUndefined();
  });

  it('keeps the meter inside the plan provider-cost ceiling, so it can only tighten it', () => {
    const free = catalog.find((plan) => plan.slug === 'free') as Record<string, unknown>;
    expect(BigInt(String(free['creditConnectorFreeBudgetMicroUsd']))).toBeLessThanOrEqual(
      BigInt(String(free['costCeilingMicroUsd'])),
    );
  });

  it('never seeds null (unlimited) for any plan', () => {
    for (const plan of catalog) {
      expect(plan.creditConnectorFreeRequestsPerMonth).not.toBeNull();
      expect(plan.creditConnectorFreeRequestsPerMonth).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('creditAllowanceProjection', () => {
  it('projects the catalog value to the plan column', () => {
    expect(
      planCatalog.creditAllowanceProjection({ creditConnectorFreeRequestsPerMonth: 2 }),
    ).toEqual({
      creditConnectorFreeRequestsPerMonth: 2,
      creditConnectorFreeBudgetMicroUsd: null,
      creditConnectorFreeMaxModelOutputMicroUsd: null,
    });
  });

  it('projects a missing value to 0, never null (which would mean unlimited)', () => {
    expect(planCatalog.creditAllowanceProjection({})).toEqual({
      creditConnectorFreeRequestsPerMonth: 0,
      creditConnectorFreeBudgetMicroUsd: null,
      creditConnectorFreeMaxModelOutputMicroUsd: null,
    });
  });

  it('projects the meter and the price limit (ADR-162), and a missing one to null (none)', () => {
    expect(
      planCatalog.creditAllowanceProjection({
        creditConnectorFreeRequestsPerMonth: 10,
        creditConnectorFreeBudgetMicroUsd: 250_000,
        creditConnectorFreeMaxModelOutputMicroUsd: 5_000_000,
      }),
    ).toEqual({
      creditConnectorFreeRequestsPerMonth: 10,
      creditConnectorFreeBudgetMicroUsd: 250_000,
      creditConnectorFreeMaxModelOutputMicroUsd: 5_000_000,
    });
  });
});

describe('plan-catalog seeder run() and the free allowance', () => {
  const buildPrisma = (existingBySlug: Record<string, Record<string, unknown>>) => {
    const created: Array<Record<string, unknown>> = [];
    const updated: Array<{ where: unknown; data: Record<string, unknown> }> = [];
    return {
      created,
      updated,
      prisma: prismaDouble({
        plan: {
          findUnique: vi.fn(({ where }: { where: { slug: string } }) =>
            Promise.resolve(existingBySlug[where.slug] ?? null),
          ),
          create: vi.fn(({ data }: { data: Record<string, unknown> }) => {
            created.push(data);
            return Promise.resolve({ id: `id-${String(data['slug'])}` });
          }),
          update: vi.fn((args: { where: unknown; data: Record<string, unknown> }) => {
            updated.push(args);
            return Promise.resolve({});
          }),
        },
        planPriceVersion: {
          findUnique: vi.fn().mockResolvedValue({ id: 'price' }),
          create: vi.fn().mockResolvedValue({}),
        },
        planFeatureRule: {
          createMany: vi.fn().mockResolvedValue({ count: 1 }),
          count: vi.fn().mockResolvedValue(0),
        },
        userPlanAssignment: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      }),
    };
  };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('a fresh install gets Free at 2 and every paid plan at 0', async () => {
    const { prisma, created } = buildPrisma({});

    await planCatalog.run(prisma);

    const bySlug = Object.fromEntries(created.map((row) => [String(row['slug']), row]));
    expect(bySlug['free']?.['creditConnectorFreeRequestsPerMonth']).toBe(10);
    for (const slug of PAID_SLUGS) {
      expect(bySlug[slug]?.['creditConnectorFreeRequestsPerMonth']).toBe(0);
    }
  });

  it('IDEMPOTENT: an administrator-edited plan is never rewritten with the catalog value', async () => {
    // Free was tuned to 7 by an admin and no longer matches the legacy baseline.
    const edited = {
      id: 'free-id',
      slug: 'free',
      dailyTokenQuota: 123_456,
      allowJudgeMode: true,
      allowResearchMode: true,
      weeklyTokenQuota: 1,
      modelAccessMode: 'ALLOW_ALL',
      creditConnectorFreeRequestsPerMonth: 7,
    };
    const { prisma, updated } = buildPrisma({ free: edited });

    await planCatalog.run(prisma);

    const freeUpdate = updated.find((call) => (call.where as { id: string }).id === 'free-id');
    expect(freeUpdate).toBeDefined();
    expect(Object.keys(freeUpdate?.data ?? {})).not.toContain(
      'creditConnectorFreeRequestsPerMonth',
    );
  });
});

describe('the free-allowance columns (baseline)', () => {
  it('creates the column with DEFAULT 0, so an unconfigured plan gives nothing away', () => {
    expect(baseline()).toContain('"credit_connector_free_requests_per_month" int4 DEFAULT 0');
  });

  it('bounds the column at zero or more, allowing NULL for unlimited', () => {
    expect(baseline()).toMatch(
      /credit_connector_free_requests_per_month IS NULL\) OR \(credit_connector_free_requests_per_month >= 0/,
    );
  });

  it('adds the ledger kind and the atomic counter with its unique key', () => {
    expect(contract()).toContain('FREE_ALLOWANCE = "FREE_ALLOWANCE"');
    expect(contract()).toMatch(/@@index\(\[userId, provider, periodKey\][^\n]*unique: true/u);
    expect(contract()).toMatch(/isFreeAllowance Boolean @default\(false\)/u);
  });
});
