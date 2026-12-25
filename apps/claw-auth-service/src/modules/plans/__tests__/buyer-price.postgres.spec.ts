// What a buyer pays, on a REAL PostgreSQL with every migration applied. Opt-in: set BUYER_PRICE_PG_URL to a
// throwaway database that already has the migrations.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, sep } from 'node:path';
import type { PrismaPg as PrismaPgClass } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BillingIntervalKind, type PrismaClient } from '../../../generated/prisma';
import { BuyerPriceRepository } from '../repositories/buyer-price.repository';
import { PlanBillingRepository } from '../repositories/plan-billing.repository';
import { BuyerPriceService } from '../services/buyer-price.service';

const URL = process.env['BUYER_PRICE_PG_URL'];
const load = createRequire(import.meta.url);

/** Workers are reused between spec files, so the generated client is loaded afresh. */
function loadFreshClient(): { PrismaClient: typeof PrismaClient } {
  const root = `${dirname(load.resolve('../../../generated/prisma'))}${sep}`;
  for (const path of Object.keys(load.cache)) {
    if (path.startsWith(root)) {
      Reflect.deleteProperty(load.cache, path);
    }
  }
  return load('../../../generated/prisma') as { PrismaClient: typeof PrismaClient };
}

const { MONTHLY, YEARLY } = BillingIntervalKind;
const day = 86_400_000;

describe.skipIf(!URL)('what a buyer pays, on a real PostgreSQL', () => {
  let prisma: PrismaClient;
  let billing: PlanBillingRepository;
  let service: BuyerPriceService;

  beforeAll(() => {
    const generated = loadFreshClient();
    const { PrismaPg } = load('@prisma/adapter-pg') as { PrismaPg: typeof PrismaPgClass };
    prisma = new generated.PrismaClient({ adapter: new PrismaPg({ connectionString: URL ?? '' }) });
    billing = new PlanBillingRepository(prisma as never);
    service = new BuyerPriceService(new BuyerPriceRepository(prisma as never));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const publish = (planId: string, monthly: number) =>
    billing.publishPriceSet({
      planId,
      entries: [
        { billingInterval: MONTHLY, currency: 'USD', amountMinor: monthly, force: true },
        { billingInterval: YEARLY, currency: 'USD', amountMinor: monthly * 10, force: true },
      ],
      createdByUserId: 'admin',
    });

  /** A plan at 500, one subscriber with a running bought term of it, then a rise to 700. */
  const scenario = async (grantType: 'PAID_SUBSCRIPTION' | 'ADMIN_GRANT', endsInDays: number) => {
    const suffix = randomUUID();
    const plan = await prisma.plan.create({ data: { name: suffix, slug: suffix } });
    const [monthly] = await publish(plan.id, 500);
    const user = await prisma.user.create({
      data: { email: `${suffix}@example.test`, username: suffix, passwordHash: 'x' },
    });
    await prisma.userPlanAssignment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        grantType,
        planPriceVersionId: monthly?.id ?? null,
        entitlementValidUntil: new Date(Date.now() + endsInDays * day),
      },
    });
    const risen = await publish(plan.id, 700);
    return { planId: plan.id, userId: user.id, risen };
  };

  const amount = async (planId: string, interval: BillingIntervalKind, buyer: string) =>
    (await service.findPrice(planId, interval, buyer))?.amountMinor;

  const tell = (userId: string, newPriceVersionId: string, status: 'SENT' | 'FAILED') =>
    prisma.priceChangeNotice.create({
      data: {
        userId,
        assignmentId: randomUUID(),
        newPriceVersionId,
        oldPriceVersionId: randomUUID(),
        oldAmountMinor: 500,
        newAmountMinor: 700,
        currency: 'USD',
        periodEnd: new Date(Date.now() + 10 * day),
        status,
        sentAt: status === 'SENT' ? new Date() : null,
      },
    });

  it('keeps the old price for an existing subscriber until the mail was sent', async () => {
    const { planId, userId, risen } = await scenario('PAID_SUBSCRIPTION', 5);

    expect(await amount(planId, MONTHLY, userId)).toBe(500);
    expect(await amount(planId, YEARLY, userId)).toBe(5000);
    expect(await amount(planId, MONTHLY, randomUUID())).toBe(700);

    await tell(userId, risen[0]?.id ?? '', 'SENT');

    expect(await amount(planId, MONTHLY, userId)).toBe(700);
    expect(await amount(planId, YEARLY, userId)).toBe(5000);
  });

  it('lists the prices the buyer keeps, every length, and nothing for anybody else', async () => {
    const { userId, risen } = await scenario('PAID_SUBSCRIPTION', 5);
    const kept = async (buyer: string) =>
      (await service.keptPrices(buyer)).map((price) => price.amountMinor).sort((a, b) => a - b);

    expect(await kept(userId)).toEqual([500, 5000]);
    expect(await kept(randomUUID())).toEqual([]);

    await tell(userId, risen[0]?.id ?? '', 'SENT');
    expect(await kept(userId)).toEqual([5000]);
  });

  it('does not count a mail the server refused', async () => {
    const { planId, userId, risen } = await scenario('PAID_SUBSCRIPTION', 5);
    await tell(userId, risen[0]?.id ?? '', 'FAILED');

    expect(await amount(planId, MONTHLY, userId)).toBe(500);
  });

  it('charges the current price once the bought term has run out', async () => {
    const { planId, userId } = await scenario('PAID_SUBSCRIPTION', -1);

    expect(await amount(planId, MONTHLY, userId)).toBe(700);
  });

  it('charges the current price to a plan that was granted, not bought', async () => {
    const { planId, userId } = await scenario('ADMIN_GRANT', 5);

    expect(await amount(planId, MONTHLY, userId)).toBe(700);
  });
});
