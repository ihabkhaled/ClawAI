import { vi } from 'vitest';

import { billingEventSchema } from '../../schemas/billing-event.schema';
import { type ApplyEntitlementInput } from '../../types/entitlement-inbox.types';
import { findPaidFields, markPaymentReturned, toPaidPeriodMs } from '../paid-terms.utility';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const at = (iso: string): number => new Date(iso).getTime();
const PAID_AT = at('2027-01-30T12:00:00.000Z');

const input = (over: Partial<ApplyEntitlementInput> = {}): ApplyEntitlementInput =>
  ({
    userId: 'u1',
    subscriptionId: 's1',
    effectiveAtMs: PAID_AT,
    entitlementValidUntilMs: at('2027-03-05T12:00:00.000Z'),
    ...over,
  }) as ApplyEntitlementInput;

function build(rows: unknown[] = [], billingInterval: string | null = null) {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = prismaDouble({
    userPlanAssignment: { findMany: vi.fn().mockResolvedValue(rows), updateMany },
    planPriceVersion: {
      findUnique: vi.fn().mockResolvedValue(billingInterval ? { billingInterval } : null),
    },
  });
  return { prisma, updateMany };
}

describe('paid period fields from payment events', () => {
  it('reads paidPeriodStart and paidPeriodEnd only when the producer sends them', () => {
    expect(toPaidPeriodMs({})).toEqual({});
    expect(
      toPaidPeriodMs({
        paidPeriodStart: '2027-01-30T12:00:00.000Z',
        paidPeriodEnd: '2027-02-28T12:00:00.000Z',
      }),
    ).toEqual({ paidPeriodStartMs: PAID_AT, paidPeriodEndMs: at('2027-02-28T12:00:00.000Z') });
    expect(billingEventSchema.shape).toHaveProperty('paidPeriodStart');
  });

  it('without the fields, anchors on the event and pays one month, grace days excluded', async () => {
    const fields = await findPaidFields(build().prisma, input(), null);
    expect(fields.paidPeriodAnchorAt).toEqual(new Date(PAID_AT));
    expect(fields.paidThroughAt).toEqual(new Date('2027-02-28T12:00:00.000Z'));
  });

  it('with the fields, uses the start and end the producer sent', async () => {
    const fields = await findPaidFields(
      build().prisma,
      input({
        paidPeriodStartMs: at('2027-01-29T08:00:00.000Z'),
        paidPeriodEndMs: at('2027-02-27T08:00:00.000Z'),
      }),
      null,
    );
    expect(fields).toEqual({
      paidPeriodAnchorAt: new Date('2027-01-29T08:00:00.000Z'),
      paidThroughAt: new Date('2027-02-27T08:00:00.000Z'),
    });
  });

  it('takes twelve months from a yearly price version', async () => {
    const fields = await findPaidFields(
      build([], 'YEARLY').prisma,
      input({ planPriceVersionId: 'v', entitlementValidUntilMs: at('2028-02-10T00:00:00.000Z') }),
      'v',
    );
    expect(fields.paidThroughAt).toEqual(new Date('2028-01-30T12:00:00.000Z'));
  });

  it('keeps the anchor and the paid time on a later event of the same subscription', async () => {
    const known = {
      paidPeriodAnchorAt: new Date(PAID_AT),
      paidThroughAt: new Date('2027-02-28T12:00:00.000Z'),
    };
    const later = input({ effectiveAtMs: at('2027-02-10T00:00:00.000Z') });
    expect(await findPaidFields(build([known]).prisma, later, null)).toEqual(known);
  });

  it('leaves a subscription bought before paid months on the calendar month', async () => {
    const old = { paidPeriodAnchorAt: null, paidThroughAt: null };
    expect(await findPaidFields(build([old]).prisma, input(), null)).toEqual(old);
  });

  it('marks every paid row of a returned subscription, and nothing when none is named', async () => {
    const named = build();
    await markPaymentReturned(named.prisma, input(), null);
    expect(named.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { paidRefundedAt: new Date(PAID_AT) } }),
    );
    const unnamed = build();
    await markPaymentReturned(unnamed.prisma, input({ subscriptionId: null }), null);
    expect(unnamed.updateMany).not.toHaveBeenCalled();
  });
});
