// Once per user and price version, on a REAL PostgreSQL with every migration applied. Opt-in: set
// PRICE_NOTICE_PG_URL to a throwaway database that already has the migrations.
import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, sep } from 'node:path';
import type { PrismaPg as PrismaPgClass } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PriceChangeNoticeStatus, type PrismaClient } from '../../../generated/prisma';
import { PriceChangeNoticeRepository } from '../repositories/price-change-notice.repository';
import type { NoticeClaim } from '../types/price-change-notice.types';

const URL = process.env['PRICE_NOTICE_PG_URL'];
// The generated client is CommonJS with a wasm compiler: it is loaded by Node, not by the test bundler.
const load = createRequire(import.meta.url);

/**
 * Workers are reused between spec files, and the shared setup deletes the globals a file added while Node
 * keeps the modules that added them. A client loaded by an earlier file then fails every query with
 * "reading 'set_message'". Loading it again puts its global back.
 */
function loadFreshClient(): { PrismaClient: typeof PrismaClient } {
  const root = `${dirname(load.resolve('../../../generated/prisma'))}${sep}`;
  for (const path of Object.keys(load.cache)) {
    if (path.startsWith(root)) {
      Reflect.deleteProperty(load.cache, path);
    }
  }
  return load('../../../generated/prisma') as { PrismaClient: typeof PrismaClient };
}

describe.skipIf(!URL)('price change notice claims, on a real PostgreSQL', () => {
  let prisma: PrismaClient;
  let repository: PriceChangeNoticeRepository;
  const claim = (over: Partial<NoticeClaim> = {}): NoticeClaim => ({
    userId: randomUUID(),
    assignmentId: randomUUID(),
    newPriceVersionId: 'v-new',
    oldPriceVersionId: 'v-old',
    oldAmountMinor: 500,
    newAmountMinor: 700,
    currency: 'USD',
    periodEnd: new Date('2027-02-01T00:00:00.000Z'),
    ...over,
  });

  beforeAll(() => {
    const generated = loadFreshClient();
    const { PrismaPg } = load('@prisma/adapter-pg') as { PrismaPg: typeof PrismaPgClass };
    prisma = new generated.PrismaClient({ adapter: new PrismaPg({ connectionString: URL ?? '' }) });
    repository = new PriceChangeNoticeRepository(prisma as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('gives one of ten parallel runs the right to send', async () => {
    const one = claim();

    const ids = await Promise.all(Array.from({ length: 10 }, () => repository.claim(one, 3)));

    expect(ids.filter((id) => id !== null)).toHaveLength(1);
    expect(await prisma.priceChangeNotice.count({ where: { userId: one.userId } })).toBe(1);
  });

  it('never gives it again after a send, or while a run that died holds it', async () => {
    const sent = claim();
    const id = await repository.claim(sent, 3);
    expect(await repository.claim(sent, 3)).toBeNull();
    await repository.markSent(id ?? '', new Date());

    expect(await repository.claim(sent, 3)).toBeNull();
  });

  it('sends no second mail when the same price is published again for the same term', async () => {
    const first = claim();
    await repository.claim(first, 3);

    expect(await repository.claim({ ...first, newPriceVersionId: 'v-shares' }, 3)).toBeNull();
  });

  it('retries a refused send up to the limit, once per parallel round', async () => {
    const one = claim();
    const id = (await repository.claim(one, 2)) ?? '';
    await repository.markFailed(id, 'Error');

    const retries = await Promise.all([repository.claim(one, 2), repository.claim(one, 2)]);
    expect(retries.filter((value) => value !== null)).toEqual([id]);
    await repository.markFailed(id, 'Error');

    expect(await repository.claim(one, 2)).toBeNull();
    const row = await prisma.priceChangeNotice.findUnique({ where: { id } });
    expect(row?.status).toBe(PriceChangeNoticeStatus.FAILED);
    expect(row?.attempts).toBe(2);
  });

  it('reads only running paid terms of payers, with the version on sale and the one paid', async () => {
    const tag = randomUUID();
    // The database is shared by every run of this file, and the query is not scoped to one plan: this run
    // takes its own stretch of the calendar, so no other run's rows fall into its window.
    const epoch = Date.UTC(3000, 0, 1) + randomInt(1, 1_000_000) * 100 * 86_400_000;
    const day = (offset: number): Date => new Date(epoch + offset * 86_400_000);
    const now = day(0);
    const soon = day(5);
    const plan = await prisma.plan.create({ data: { name: tag, slug: tag } });
    const price = await prisma.planPriceVersion.create({
      data: {
        planId: plan.id,
        billingInterval: 'MONTHLY',
        amountMinor: 500,
        version: 1,
        activeKey: `${plan.id}:MONTHLY`,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      },
    });
    const add = async (name: string, over: Record<string, unknown> = {}): Promise<string> => {
      const user = await prisma.user.create({
        data: {
          email: `${name}-${tag}@example.test`,
          username: `${name}-${tag}`,
          passwordHash: 'x',
          status: 'ACTIVE',
        },
      });
      await prisma.userPlanAssignment.create({
        data: {
          userId: user.id,
          planId: plan.id,
          planPriceVersionId: price.id,
          grantType: 'PAID_SUBSCRIPTION',
          sourceSubscriptionId: `sub-${name}`,
          entitlementValidUntil: soon,
          ...over,
        },
      });
      return user.id;
    };
    const payer = await add('payer');
    await add('granted', { grantType: 'ADMIN_GRANT' });
    await add('migrated', { grantType: 'MIGRATION' });
    await add('promo', { grantType: 'PROMOTIONAL' });
    // A trial is auth's own assignment: the default provenance and no payment behind it.
    await add('trial', { grantType: 'FREE_DEFAULT', sourceSubscriptionId: null });
    await add('nopayment', { sourceSubscriptionId: null });
    await add('ended', { entitlementValidUntil: day(-9) });
    await add('later', { entitlementValidUntil: day(50) });
    await add('replaced', { status: 'EXPIRED' });

    const until = day(14);
    const found = await repository.findCandidates(now, until, null);

    expect(found.map((row) => row.userId)).toEqual([payer]);
    // Nobody paid for a term ending here: an empty answer, not an error.
    expect(await repository.findCandidates(day(200), day(214), null)).toEqual([]);
    const last = found.at(-1)?.assignmentId ?? '';
    expect(await repository.findCandidates(now, until, last)).toEqual([]);
    expect((await repository.findOnSale(plan.id, 'MONTHLY'))?.id).toBe(price.id);
    expect((await repository.findPaidVersion(plan.id, 'MONTHLY', now))?.id).toBe(price.id);
    expect(await repository.findPaidVersion(plan.id, 'YEARLY', now)).toBeNull();
  });
});
