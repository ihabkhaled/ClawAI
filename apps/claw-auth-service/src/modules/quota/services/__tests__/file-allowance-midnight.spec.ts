// The daily file count around midnight, on the real policy and the real repository over an in-memory table,
// with an injected clock (fake timers): the machine's time is never changed. A day is a UTC day.
import { vi } from 'vitest';

import { PlanFeatureKey } from '../../../../generated/prisma';
import { createMemoryFeatureLedger } from '../../__tests__/support/memory-feature-ledger.helper';
import { FeatureUsageRepository } from '../../repositories/feature-usage.repository';
import { FeaturePolicyService } from '../feature-policy.service';

const FEATURE = PlanFeatureKey.FILE_TRANSFORM;
const LIMIT = 2;

const build = () => {
  const ledger = createMemoryFeatureLedger();
  const reader = { get: (definition: { default: number }): number => definition.default };
  const planBilling = {
    findFeatureRule: async () => ({ accessMode: 'LIMITED', limit: LIMIT, window: 'DAY' }),
  };
  const usage = new FeatureUsageRepository(ledger.prisma);
  const policy = new FeaturePolicyService(planBilling as never, usage, reader as never);
  const reserve = (requestId: string, userId = 'u1') =>
    policy.reserve({ userId, planId: 'p', feature: FEATURE, requestId, billingPeriodKey: null });
  const used = (userId = 'u1') =>
    policy
      .evaluate({ userId, planId: 'p', feature: FEATURE, billingPeriodKey: null })
      .then(({ used: count }) => count);
  return { ledger, policy, reserve, used };
};

const at = (iso: string): void => void vi.setSystemTime(new Date(iso));

describe('the daily file count around midnight (UTC)', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-22T23:59:58.000Z') }));
  afterEach(() => void vi.useRealTimers());

  it('is full until the last millisecond of the day and empty from the first of the next', async () => {
    const { policy, reserve, used } = build();
    for (const key of ['a', 'b']) {
      const held = await reserve(key);
      if (!held.ok) throw new Error('should have been held');
      await policy.consume(held.reservationId);
    }
    at('2026-12-22T23:59:59.999Z');
    expect(await reserve('c')).toMatchObject({ ok: false, used: 2, limit: 2 });
    expect(await used()).toBe(2);

    at('2026-12-23T00:00:00.000Z');
    expect(await used()).toBe(0);
    expect(await reserve('c')).toMatchObject({ ok: true });
    expect(await used()).toBe(1);
  });

  it('counts a file in the day it was started in, even when it is delivered after midnight', async () => {
    const { ledger, policy, reserve, used } = build();
    const held = await reserve('slow');
    if (!held.ok) throw new Error('should have been held');

    at('2026-12-23T00:00:05.000Z');
    await policy.consume(held.reservationId);

    expect(ledger.rows.map(({ periodKey, state }) => [periodKey, state])).toEqual([
      ['2026-12-22', 'CONSUMED'],
    ]);
    expect(await used()).toBe(0);
    // The new day still has both places.
    expect(await reserve('x')).toMatchObject({ ok: true });
    expect(await reserve('y')).toMatchObject({ ok: true });
    expect(await reserve('z')).toMatchObject({ ok: false, used: 2 });
  });

  it('answers a repeat of a delivered request after midnight with the same file, not a new place', async () => {
    const { ledger, policy, reserve, used } = build();
    const first = await reserve('same');
    if (!first.ok) throw new Error('should have been held');
    await policy.consume(first.reservationId);

    at('2026-12-23T00:00:10.000Z');
    const again = await reserve('same');

    expect(again).toMatchObject({
      ok: true,
      reservationId: first.reservationId,
      existing: 'CONSUMED',
    });
    expect(ledger.rows).toHaveLength(1);
    expect(await used()).toBe(0);
  });

  it('puts a failed file that is tried again after midnight into the new day', async () => {
    const { ledger, policy, reserve, used } = build();
    const first = await reserve('retry');
    if (!first.ok) throw new Error('should have been held');
    await policy.release(first.reservationId);
    expect(await used()).toBe(0);

    at('2026-12-23T00:00:10.000Z');
    const second = await reserve('retry');

    expect(second).toMatchObject({ ok: true, reservationId: first.reservationId, existing: null });
    expect(ledger.rows.map(({ periodKey, state }) => [periodKey, state])).toEqual([
      ['2026-12-23', 'RESERVED'],
    ]);
    expect(await used()).toBe(1);
  });

  it('follows UTC, not the user: 00:30 in Cairo is still the same UTC day', async () => {
    const { policy, reserve } = build();
    at('2026-12-22T22:30:00.000Z');
    for (const key of ['a', 'b']) {
      const held = await reserve(key);
      if (!held.ok) throw new Error('should have been held');
      await policy.consume(held.reservationId);
    }

    expect(await reserve('c')).toMatchObject({ ok: false, used: 2 });
  });

  it.each([
    ['a new year', '2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00.000Z'],
    ['a leap day', '2028-02-28T23:59:59.999Z', '2028-02-29T00:00:00.000Z'],
    ['the day after a leap day', '2028-02-29T23:59:59.999Z', '2028-03-01T00:00:00.000Z'],
  ])('starts a new count at %s', async (_label, before, after) => {
    const { policy, reserve, used } = build();
    at(before);
    for (const key of ['a', 'b']) {
      const held = await reserve(key);
      if (!held.ok) throw new Error('should have been held');
      await policy.consume(held.reservationId);
    }
    expect(await reserve('c')).toMatchObject({ ok: false });

    at(after);

    expect(await used()).toBe(0);
    expect(await reserve('c')).toMatchObject({ ok: true });
  });

  it('keeps two users apart across the same midnight', async () => {
    const { policy, reserve, used } = build();
    for (const key of ['a', 'b']) {
      const held = await reserve(key, 'u1');
      if (!held.ok) throw new Error('should have been held');
      await policy.consume(held.reservationId);
    }
    at('2026-12-23T00:00:00.000Z');
    expect(await reserve('c', 'u2')).toMatchObject({ ok: true });
    expect(await used('u1')).toBe(0);
    expect(await used('u2')).toBe(1);
  });
});
