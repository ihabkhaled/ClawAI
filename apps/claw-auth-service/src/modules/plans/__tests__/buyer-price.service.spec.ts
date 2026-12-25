// An existing subscriber pays the old price until the price change mail was sent to them.
import { type Mock, vi } from 'vitest';

import { BillingIntervalKind } from '../../../generated/prisma';
import { activePriceQuerySchema } from '../dto/plan-catalog.dto';
import { BuyerPriceService } from '../services/buyer-price.service';
import type { BuyerPriceRepository } from '../repositories/buyer-price.repository';

const version = (id: string, amountMinor: number, over: Record<string, unknown> = {}) => ({
  id,
  planId: 'plan-pro',
  billingInterval: BillingIntervalKind.MONTHLY,
  currency: 'USD',
  amountMinor,
  version: 1,
  isActive: false,
  effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
  ...over,
});
const OLD = version('v-old', 500);
const MID = version('v-mid', 600);
const NEW = version('v-new', 700, { isActive: true });

describe('BuyerPriceService', () => {
  let repository: {
    findOnSale: Mock;
    findRunningPaidTerm: Mock;
    findCheapestSince: Mock;
    findTold: Mock;
  };
  let service: BuyerPriceService;

  const price = (buyer?: string, interval: BillingIntervalKind = BillingIntervalKind.MONTHLY) =>
    service.findPrice('plan-pro', interval, buyer);

  beforeEach(() => {
    repository = {
      findOnSale: vi.fn().mockResolvedValue(NEW),
      findRunningPaidTerm: vi
        .fn()
        .mockResolvedValue({ startsAt: new Date('2026-03-01T00:00:00.000Z'), version: OLD }),
      findCheapestSince: vi.fn().mockResolvedValue(null),
      findTold: vi.fn().mockResolvedValue(null),
    };
    service = new BuyerPriceService(repository as unknown as BuyerPriceRepository);
  });

  it('charges an existing subscriber the old price when no mail was sent', async () => {
    await expect(price('user-1')).resolves.toMatchObject({ id: 'v-old', amountMinor: 500 });
  });

  it('charges the current price once the mail for it was sent', async () => {
    repository.findTold.mockResolvedValue(NEW);

    await expect(price('user-1')).resolves.toMatchObject({ id: 'v-new' });
  });

  it('charges the price the mail named when it has risen again since', async () => {
    repository.findTold.mockResolvedValue(MID);

    await expect(price('user-1')).resolves.toMatchObject({ id: 'v-mid' });
  });

  it('charges a new buyer the current price', async () => {
    repository.findRunningPaidTerm.mockResolvedValue(null);

    await expect(price('user-2')).resolves.toMatchObject({ id: 'v-new' });
  });

  it('answers the current price when no buyer is named', async () => {
    await expect(price()).resolves.toMatchObject({ id: 'v-new' });
    expect(repository.findRunningPaidTerm).not.toHaveBeenCalled();
  });

  it('never charges more than the price on sale', async () => {
    repository.findOnSale.mockResolvedValue(version('v-cheap', 400, { isActive: true }));

    await expect(price('user-1')).resolves.toMatchObject({ id: 'v-cheap' });
  });

  it('does not compare amounts of two currencies', async () => {
    repository.findOnSale.mockResolvedValue(version('v-eur', 700, { currency: 'EUR' }));

    await expect(price('user-1')).resolves.toMatchObject({ id: 'v-eur' });
  });

  it('keeps the old price of another length, as it was when their version was published', async () => {
    const yearlyOld = version('y-old', 5000, { billingInterval: BillingIntervalKind.YEARLY });
    repository.findOnSale.mockResolvedValue(
      version('y-new', 7000, { billingInterval: BillingIntervalKind.YEARLY }),
    );
    repository.findCheapestSince.mockResolvedValue(yearlyOld);

    await expect(price('user-1', BillingIntervalKind.YEARLY)).resolves.toMatchObject({
      id: 'y-old',
    });
    expect(repository.findCheapestSince).toHaveBeenCalledWith(
      'plan-pro',
      BillingIntervalKind.YEARLY,
      'USD',
      OLD.effectiveFrom,
    );
  });

  it('charges the current price of another length to a buyer of a price still on sale', async () => {
    repository.findRunningPaidTerm.mockResolvedValue({ startsAt: new Date(), version: NEW });
    repository.findOnSale.mockResolvedValue(
      version('y-new', 7000, { billingInterval: BillingIntervalKind.YEARLY }),
    );

    await expect(price('user-1', BillingIntervalKind.YEARLY)).resolves.toMatchObject({
      id: 'y-new',
    });
  });

  it('reads the prices since the term started for a term with no version', async () => {
    repository.findRunningPaidTerm.mockResolvedValue({
      startsAt: new Date('2026-03-01T00:00:00.000Z'),
      version: null,
    });
    repository.findCheapestSince.mockResolvedValue(OLD);

    await expect(price('user-1')).resolves.toMatchObject({ id: 'v-old' });
  });

  it('answers null when the plan has no price on sale', async () => {
    repository.findOnSale.mockResolvedValue(null);

    await expect(price('user-1')).resolves.toBeNull();
  });
});

describe('the prices one buyer keeps', () => {
  const OLD_PRICE = version('v-old', 500);
  const NEW_PRICE = version('v-new', 700, { isActive: true });
  const repository = {
    findRunningPaidPlanIds: vi.fn(),
    listOnSale: vi.fn(),
    findRunningPaidTerm: vi.fn(),
    findVersionPublishedBy: vi.fn(),
    findCheapestSince: vi.fn(),
    findTold: vi.fn(),
  };
  const service = new BuyerPriceService(repository as unknown as BuyerPriceRepository);

  beforeEach(() => {
    repository.findRunningPaidPlanIds.mockResolvedValue(['plan-pro']);
    repository.listOnSale.mockResolvedValue([NEW_PRICE]);
    repository.findRunningPaidTerm.mockResolvedValue({ startsAt: new Date(), version: OLD_PRICE });
    repository.findTold.mockResolvedValue(null);
  });

  it('lists only what differs from the price on sale', async () => {
    await expect(service.keptPrices('user-1')).resolves.toMatchObject([
      { id: 'v-old', amountMinor: 500 },
    ]);

    repository.findTold.mockResolvedValue(NEW_PRICE);
    await expect(service.keptPrices('user-1')).resolves.toEqual([]);
  });

  it('reads no price for somebody with no running bought term', async () => {
    repository.findRunningPaidPlanIds.mockResolvedValue([]);
    repository.listOnSale.mockClear();

    await expect(service.keptPrices('user-2')).resolves.toEqual([]);
    expect(repository.listOnSale).not.toHaveBeenCalled();
  });
});

describe('the buyer named on the internal price query', () => {
  const query = { planId: 'plan-pro', billingInterval: BillingIntervalKind.MONTHLY };

  it('is optional, and bounded', () => {
    expect(activePriceQuerySchema.safeParse(query).success).toBe(true);
    expect(activePriceQuerySchema.safeParse({ ...query, buyerUserId: 'user-1' }).success).toBe(
      true,
    );
    expect(activePriceQuerySchema.safeParse({ ...query, buyerUserId: '' }).success).toBe(false);
    expect(
      activePriceQuerySchema.safeParse({ ...query, buyerUserId: 'x'.repeat(65) }).success,
    ).toBe(false);
  });
});
