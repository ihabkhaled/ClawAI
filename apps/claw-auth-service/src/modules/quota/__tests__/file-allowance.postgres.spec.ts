// The daily file allowance against a REAL PostgreSQL: the plan rows the migration writes, a reseed after an
// admin edit, the per-user lock, and the plan API. Runs only when FILE_ALLOWANCE_PG_URL names a THROWAWAY
// database with every auth migration applied (never prod or dev data). Run it on its own: other specs in a
// shared worker mock the generated client.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PlanFeatureKey, PrismaClient } from '../../../generated/prisma';
import { PlanBillingRepository } from '../../plans/repositories/plan-billing.repository';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { toFileAllowanceFields } from '../../plans/utilities/file-allowance-rule.utility';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { FeatureReleaseCause } from '../enums/feature-release-cause.enum';
import { FeatureUsageRepository } from '../repositories/feature-usage.repository';
import { FeaturePolicyService } from '../services/feature-policy.service';

const planCatalogSeeder = createRequire(import.meta.url)(
  '../../../../prisma/seeders/plan-catalog.seeder.cjs',
) as { run: (client: PrismaClient) => Promise<unknown> };

const URL = process.env['FILE_ALLOWANCE_PG_URL'];
const ALLOWANCE_SQL = readFileSync(
  join(
    import.meta.dirname,
    '../../../../prisma/migrations/20261222100100_plan_file_transform_allowance/migration.sql',
  ),
  'utf8',
);
const FILE_TRANSFORM = PlanFeatureKey.FILE_TRANSFORM;

describe.skipIf(URL === undefined)('file allowance on a real PostgreSQL', () => {
  let prisma: PrismaClient;
  let plans: PlansRepository;
  let policy: FeaturePolicyService;

  const ruleOf = async (slug: string) => {
    const plan = await prisma.plan.findUniqueOrThrow({
      where: { slug },
      include: { featureRules: { where: { feature: FILE_TRANSFORM } } },
    });
    const rule = plan.featureRules[0];
    return rule === undefined ? null : [rule.accessMode, rule.limit, rule.window];
  };
  const newPlan = async (fields: Record<string, unknown> = {}) => {
    const slug = `custom-${randomUUID()}`;
    return plans.create({ slug, name: slug, ...fields } as never);
  };
  const newUser = async (): Promise<string> => {
    const id = `pg-${randomUUID()}`;
    await prisma.$executeRaw`INSERT INTO users (id, email, username, password_hash, updated_at)
      VALUES (${id}, ${`${id}@example.test`}, ${id}, 'x', now())`;
    return id;
  };
  const reserve = (userId: string, planId: string, requestId: string) =>
    policy.reserve({ userId, planId, feature: FILE_TRANSFORM, requestId, billingPeriodKey: null });

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: URL as string }) });
    plans = new PlansRepository(prisma as never);
    policy = new FeaturePolicyService(
      new PlanBillingRepository(prisma as never),
      new FeatureUsageRepository(prisma as never),
      await createLoadedSettingsReader(async () => [
        storedRow('auth.fileTransformsPerDayDefault', '3'),
        storedRow('auth.fileFailuresPerHour', '2'),
      ]),
    );
    await planCatalogSeeder.run(prisma);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('the migration fills a system and a custom plan that has no rule, and never rewrites one', async () => {
    const custom = await newPlan();
    const edited = await newPlan({ maxFileTransformsPerDay: 7 });
    const off = await newPlan({ maxFileTransformsPerDay: 0 });
    const uncapped = await newPlan({ maxFileTransformsPerDay: null });
    await prisma.planFeatureRule.deleteMany({
      where: { feature: FILE_TRANSFORM, plan: { slug: { in: ['pro', 'unlimited'] } } },
    });

    await prisma.$executeRawUnsafe(ALLOWANCE_SQL);
    await prisma.$executeRawUnsafe(ALLOWANCE_SQL);

    await expect(ruleOf('pro')).resolves.toEqual(['LIMITED', 500, 'DAY']);
    await expect(ruleOf('unlimited')).resolves.toEqual(['LIMITED', 2000, 'DAY']);
    await expect(ruleOf(custom.slug)).resolves.toEqual(['LIMITED', 20, 'DAY']);
    await expect(ruleOf(edited.slug)).resolves.toEqual(['LIMITED', 7, 'DAY']);
    await expect(ruleOf(off.slug)).resolves.toEqual(['DISABLED', null, 'DAY']);
    await expect(ruleOf(uncapped.slug)).resolves.toEqual(['ENABLED', null, 'DAY']);
  });

  it('a reseed keeps the number an admin set through the plan API', async () => {
    const free = await prisma.plan.findUniqueOrThrow({ where: { slug: 'free' } });
    const saved = await plans.update(free.id, { maxFileTransformsPerDay: 5 });
    expect(toFileAllowanceFields(saved.featureRules).maxFileTransformsPerDay).toBe(5);

    await planCatalogSeeder.run(prisma);
    await prisma.$executeRawUnsafe(ALLOWANCE_SQL);

    await expect(ruleOf('free')).resolves.toEqual(['LIMITED', 5, 'DAY']);
    // An edit of something else leaves the file rule alone.
    await plans.update(free.id, { description: 'renamed' });
    await expect(ruleOf('free')).resolves.toEqual(['LIMITED', 5, 'DAY']);
    await plans.update(free.id, { maxFileTransformsPerDay: 20 });
  });

  it('DEFAULT removes the number, the platform default applies, and a reseed does not put it back', async () => {
    const pro = await prisma.plan.findUniqueOrThrow({ where: { slug: 'pro' } });
    const userId = await newUser();

    const saved = await plans.update(pro.id, { maxFileTransformsPerDay: 'DEFAULT' });
    await planCatalogSeeder.run(prisma);

    expect(toFileAllowanceFields(saved.featureRules).maxFileTransformsPerDay).toBeUndefined();
    await expect(ruleOf('pro')).resolves.toBeNull();
    const results = [];
    for (const index of [0, 1, 2, 3]) {
      results.push(await reserve(userId, pro.id, `file:pro:${String(index)}:0`));
    }
    expect(results.at(-1)).toMatchObject({ ok: false, used: 3, limit: 3 });
    await plans.update(pro.id, { maxFileTransformsPerDay: 500 });
  });

  it('counts failures of the last hour only, and stops the next file at the cap', async () => {
    const plan = await newPlan({ maxFileTransformsPerDay: null });
    const userId = await newUser();
    for (const index of [0, 1]) {
      const held = await reserve(userId, plan.id, `file:fail:${String(index)}:0`);
      await policy.release(held.ok ? held.reservationId : '');
    }

    await expect(reserve(userId, plan.id, 'file:fail:2:0')).resolves.toMatchObject({
      ok: false,
      used: 2,
      limit: 2,
      window: 'HOUR',
    });
    await prisma.featureUsageRecord.updateMany({
      where: { userId },
      data: { releasedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });
    await expect(reserve(userId, plan.id, 'file:fail:2:0')).resolves.toMatchObject({ ok: true });
  });

  it('a burst past the cap holds exactly the cap', async () => {
    const plan = await newPlan({ maxFileTransformsPerDay: 5 });
    const userId = await newUser();

    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        reserve(userId, plan.id, `file:burst:${String(index)}:0`),
      ),
    );

    expect(results.filter((result) => result.ok)).toHaveLength(5);
    expect(results.find((result) => !result.ok)).toMatchObject({ used: 5, limit: 5 });
  });

  it('one key delivered many times holds one slot, and a failed job gives it back', async () => {
    const plan = await newPlan({ maxFileTransformsPerDay: 1 });
    const userId = await newUser();

    const same = await Promise.all(
      Array.from({ length: 6 }, () => reserve(userId, plan.id, 'file:same:0:0')),
    );
    expect(same.map((result) => result.ok && result.existing).filter((e) => e === null)).toEqual([
      null,
    ]);
    const held = same.find((result) => result.ok);
    const id = held?.ok === true ? held.reservationId : '';
    await expect(reserve(userId, plan.id, 'file:other:0:0')).resolves.toMatchObject({ ok: false });

    await expect(policy.release(id)).resolves.toBe(true);
    await expect(policy.consume(id)).resolves.toBe(false);
    const next = await reserve(userId, plan.id, 'file:other:0:0');
    expect(next).toMatchObject({ ok: true, existing: null });
    await expect(policy.consume(next.ok ? next.reservationId : '')).resolves.toBe(true);
    await expect(reserve(userId, plan.id, 'file:other:0:0')).resolves.toMatchObject({
      ok: true,
      existing: 'CONSUMED',
    });
  });

  it('a plan created later with no number uses the admin setting', async () => {
    const plan = await newPlan();
    const userId = await newUser();
    await expect(ruleOf(plan.slug)).resolves.toBeNull();

    const results = [];
    for (const index of [0, 1, 2, 3]) {
      results.push(await reserve(userId, plan.id, `file:default:${String(index)}:0`));
    }

    expect(results.map((result) => result.ok)).toEqual([true, true, true, false]);
  });

  it('a dead run is taken over by exactly one repeat, on the same slot', async () => {
    const plan = await newPlan({ maxFileTransformsPerDay: 1 });
    const userId = await newUser();
    const leased = (leaseOwner: string) =>
      policy.reserve({
        userId,
        planId: plan.id,
        feature: FILE_TRANSFORM,
        requestId: 'file:lease:0:0',
        billingPeriodKey: null,
        leaseOwner,
      });
    const first = await leased('dead');
    const id = first.ok ? first.reservationId : '';
    await expect(leased('early')).resolves.toMatchObject({ existing: 'RESERVED' });
    await prisma.featureUsageRecord.update({
      where: { id },
      data: { leaseExpiresAt: new Date(Date.now() - 1) },
    });

    const repeats = await Promise.all(
      Array.from({ length: 6 }, (_, index) => leased(`repeat-${String(index)}`)),
    );

    expect(repeats.filter((repeat) => repeat.ok && repeat.takenOver === true)).toHaveLength(1);
    expect(repeats.every((repeat) => repeat.ok && repeat.reservationId === id)).toBe(true);
    await expect(policy.renewLease(id, 'dead')).resolves.toBe(false);
    await expect(policy.release(id, { leaseOwner: 'dead' })).resolves.toBe(false);
  });

  it('a hold handed over, cancelled or turned away for want of room is not a failure', async () => {
    const plan = await newPlan({ maxFileTransformsPerDay: null });
    const userId = await newUser();
    for (const reason of Object.values(FeatureReleaseCause)) {
      const held = await reserve(userId, plan.id, `file:${randomUUID()}:0:0`);
      await policy.release(held.ok ? held.reservationId : '', { reason });
    }
    await expect(reserve(userId, plan.id, 'file:next:0:0')).resolves.toMatchObject({ ok: true });
  });

  it('an abandoned hold is freed on the next request, a fresh one is not', async () => {
    const plan = await newPlan({ maxFileTransformsPerDay: 1 });
    const userId = await newUser();
    const first = await reserve(userId, plan.id, 'file:crashed:0:0');
    await expect(reserve(userId, plan.id, 'file:next:0:0')).resolves.toMatchObject({ ok: false });

    await prisma.featureUsageRecord.update({
      where: { id: first.ok ? first.reservationId : '' },
      data: { reservedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });

    await expect(reserve(userId, plan.id, 'file:next:0:0')).resolves.toMatchObject({ ok: true });
  });
});
