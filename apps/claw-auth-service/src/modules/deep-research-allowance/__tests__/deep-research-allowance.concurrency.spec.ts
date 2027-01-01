// Idempotency and races (rule 46): one admission per (user, request id), however callers interleave.
import { vi } from 'vitest';
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';

import { DeepResearchAdmissionState as State } from '../../../generated/prisma';
import { ask, buildHarness, DOLLAR, NOW } from './deep-research-allowance.fixture';

const settle = (requestId: string, settlement: Settle, userId = 'u1') => ({
  userId,
  requestId,
  settlement,
});

describe('DeepResearchAllowanceService: races and replays', () => {
  it('holds once when the same id is admitted in parallel (included)', async () => {
    const h = buildHarness({ plan: { limit: 3 } });

    const results = await Promise.all(
      Array.from({ length: 6 }, () => h.service.admit(ask('same'), NOW)),
    );

    expect(results.every((r) => r.outcome === Outcome.INCLUDED)).toBe(true);
    expect(h.usages).toHaveLength(1);
    expect(h.rows).toHaveLength(1);
    expect(h.usage.reserveWithinCaps).toHaveBeenCalledTimes(1);
  });

  it('charges once when the same id is admitted in parallel (paid)', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await h.service.admit(ask('first'), NOW);

    const results = await Promise.all(
      Array.from({ length: 6 }, () => h.service.admit(ask('pay', true), NOW)),
    );

    expect(results.every((r) => r.outcome === Outcome.PAID)).toBe(true);
    expect(h.credit.charge).toHaveBeenCalledTimes(1);
    expect(h.wallet.available).toBe(2n * DOLLAR);
  });

  it('gives exactly one of two different ids racing for the last included job the slot', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 2n * DOLLAR });

    const [a, b] = await Promise.all([
      h.service.admit(ask('a'), NOW),
      h.service.admit(ask('b'), NOW),
    ]);

    expect([a.outcome, b.outcome].sort()).toEqual([Outcome.INCLUDED, Outcome.NEEDS_CONSENT].sort());
    expect(h.usages).toHaveLength(1);
    expect(h.wallet.available).toBe(2n * DOLLAR);
  });

  it('never exceeds the cap under many racing ids, and charges only for those who confirmed', async () => {
    const h = buildHarness({ plan: { limit: 3 }, creditMicroUsd: 20n * DOLLAR });

    const results = await Promise.all(
      Array.from({ length: 12 }, (_v, i) => h.service.admit(ask(`r${String(i)}`, true), NOW)),
    );

    expect(results.filter((r) => r.outcome === Outcome.INCLUDED)).toHaveLength(3);
    expect(results.filter((r) => r.outcome === Outcome.PAID)).toHaveLength(9);
    expect(h.usages).toHaveLength(3);
    expect(h.wallet.available).toBe(11n * DOLLAR);
  });

  it('decides a released id afresh as a new attempt: a new slot, never the old answer replayed', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 2n * DOLLAR });
    await h.service.admit(ask('job'), NOW);
    await h.service.settle(settle('job', Settle.RELEASE));

    const again = await h.service.admit(ask('job'), NOW);

    expect(again.outcome).toBe(Outcome.INCLUDED);
    expect(h.usage.reserveWithinCaps).toHaveBeenCalledTimes(2);
    expect(h.usages.map((u) => u.state)).toEqual(['RELEASED', 'RESERVED']);
    expect(h.rows[0]).toMatchObject({ attempt: 1, state: State.ACTIVE });
    expect(h.credit.charge).not.toHaveBeenCalled();
  });

  it('re-checks the count on a re-admit: a released id gets no free job when the slot was taken meanwhile', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 0n });
    await h.service.admit(ask('job'), NOW);
    await h.service.settle(settle('job', Settle.RELEASE));
    await h.service.admit(ask('other'), NOW);

    const again = await h.service.admit(ask('job'), NOW);

    expect(again.outcome).toBe(Outcome.REFUSED);
    expect(h.usages.filter((u) => u.state === 'RESERVED')).toHaveLength(1);
  });

  it('charges a re-admitted paid job again: charged twice, refunded once, wallet down one dollar', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 5n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    expect((await h.service.admit(ask('pay', true), NOW)).outcome).toBe(Outcome.PAID);
    await h.service.settle(settle('pay', Settle.RELEASE));
    expect(h.wallet.available).toBe(5n * DOLLAR);

    // The same request key comes back confirmed (the price check after a release).
    const again = await h.service.admit(ask('pay', true), NOW);

    expect(again.outcome).toBe(Outcome.PAID);
    expect(h.credit.charge).toHaveBeenCalledTimes(2);
    expect(new Set(h.credit.charge.mock.calls.map(([c]) => c.creditRequestId)).size).toBe(2);
    expect(h.credit.refund).toHaveBeenCalledTimes(1);
    expect(h.wallet.available).toBe(4n * DOLLAR);
    // The second attempt is itself refundable.
    await h.service.settle(settle('pay', Settle.RELEASE));
    expect(h.wallet.available).toBe(5n * DOLLAR);
    expect(h.credit.refund).toHaveBeenCalledTimes(2);
  });

  it('asks for consent again on a re-admit of a paid id that was released and is not confirmed', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 5n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('pay', true), NOW);
    await h.service.settle(settle('pay', Settle.RELEASE));

    const again = await h.service.admit(ask('pay'), NOW);

    expect(again.outcome).toBe(Outcome.NEEDS_CONSENT);
    expect(h.wallet.available).toBe(5n * DOLLAR);
  });

  it('keeps replaying an ACTIVE or CONSUMED id and never holds or charges it again', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 5n * DOLLAR });
    await h.service.admit(ask('a'), NOW);
    await h.service.admit(ask('p', true), NOW);
    const holdsAfterFirst = h.usage.reserveWithinCaps.mock.calls.length;
    await h.service.admit(ask('a'), NOW);
    await h.service.admit(ask('p', true), NOW);
    await h.service.settle(settle('a', Settle.CONSUME));
    await h.service.settle(settle('p', Settle.CONSUME));
    await h.service.admit(ask('a'), NOW);
    await h.service.admit(ask('p', true), NOW);

    expect(h.usage.reserveWithinCaps).toHaveBeenCalledTimes(holdsAfterFirst);
    expect(h.credit.charge).toHaveBeenCalledTimes(1);
  });

  it('answers a replayed paid job without a second charge, before and after settlement', async () => {
    const h = buildHarness({ plan: { limit: 0 + 1 }, creditMicroUsd: 3n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('pay', true), NOW);

    expect((await h.service.admit(ask('pay', true), NOW)).outcome).toBe(Outcome.PAID);
    await h.service.settle(settle('pay', Settle.CONSUME));
    expect((await h.service.admit(ask('pay', true), NOW)).outcome).toBe(Outcome.PAID);

    expect(h.credit.charge).toHaveBeenCalledTimes(1);
    expect(h.wallet.available).toBe(2n * DOLLAR);
  });

  it('waits for a fresh claim by another caller, then answers its decision', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    vi.useFakeTimers();
    try {
      await h.admissions.tryClaim({
        userId: 'u1',
        requestId: 'slow',
        billing: 'INCLUDED',
        periodKey: '2026-12',
        size: 'STANDARD',
        priceMicroUsd: DOLLAR,
        now: NOW,
      });
      const waiting = h.service.admit(ask('slow'), NOW);
      await vi.advanceTimersByTimeAsync(300);
      await h.admissions.markActive((await h.admissions.find('u1', 'slow')) as never, {
        billing: 'INCLUDED',
      });
      await vi.advanceTimersByTimeAsync(200);

      expect((await waiting).outcome).toBe(Outcome.INCLUDED);
      expect(h.usage.reserveWithinCaps).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells a caller to retry (409) when the other claim never decides but is not yet stale', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    vi.useFakeTimers();
    try {
      await h.admissions.tryClaim({
        userId: 'u1',
        requestId: 'stuck',
        billing: 'INCLUDED',
        periodKey: '2026-12',
        size: 'STANDARD',
        priceMicroUsd: DOLLAR,
        now: NOW,
      });
      const waiting = h.service.admit(ask('stuck'), NOW).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(10_000);

      expect(await waiting).toMatchObject({
        status: 409,
        code: 'DEEP_RESEARCH_ADMISSION_IN_PROGRESS',
      });
      expect(h.usages).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes over a claim whose owner crashed (older than the stale limit) and decides once', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.admissions.tryClaim({
      userId: 'u1',
      requestId: 'orphan',
      billing: 'INCLUDED',
      periodKey: '2026-12',
      size: 'STANDARD',
      priceMicroUsd: DOLLAR,
      now: new Date(NOW.getTime() - 5 * 60_000),
    });

    const [a, b] = await Promise.all([
      h.service.admit(ask('orphan'), NOW),
      h.service.admit(ask('orphan'), NOW),
    ]);

    expect([a.outcome, b.outcome]).toEqual([Outcome.INCLUDED, Outcome.INCLUDED]);
    expect(h.usages).toHaveLength(1);
  });
});

describe('DeepResearchAllowanceService.settle', () => {
  it('CONSUME commits the included count once; a repeat says it changed nothing', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.service.admit(ask('j'), NOW);

    const first = await h.service.settle(settle('j', Settle.CONSUME));
    const second = await h.service.settle(settle('j', Settle.CONSUME));

    expect(first).toMatchObject({ applied: true, state: State.CONSUMED });
    expect(second).toMatchObject({ applied: false, state: State.CONSUMED });
    expect(h.usages[0]?.state).toBe('CONSUMED');
  });

  it('RELEASE after CONSUME changes nothing and says so', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.service.admit(ask('j'), NOW);
    await h.service.settle(settle('j', Settle.CONSUME));

    const result = await h.service.settle(settle('j', Settle.RELEASE));

    expect(result).toMatchObject({ applied: false, state: State.CONSUMED });
    expect(h.usages[0]?.state).toBe('CONSUMED');
    expect(h.usage.release).not.toHaveBeenCalled();
  });

  it('CONSUME after RELEASE changes nothing and says so', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.service.admit(ask('j'), NOW);
    await h.service.settle(settle('j', Settle.RELEASE));

    const result = await h.service.settle(settle('j', Settle.CONSUME));

    expect(result).toMatchObject({ applied: false, state: State.RELEASED });
    expect(h.usages[0]?.state).toBe('RELEASED');
    expect(h.usage.consume).not.toHaveBeenCalled();
  });

  it('settles in parallel with exactly one winner', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.service.admit(ask('j'), NOW);

    const results = await Promise.all([
      h.service.settle(settle('j', Settle.CONSUME)),
      h.service.settle(settle('j', Settle.RELEASE)),
      h.service.settle(settle('j', Settle.CONSUME)),
    ]);

    expect(results.filter((r) => r.applied)).toHaveLength(1);
    expect(new Set(results.map((r) => r.state)).size).toBe(1);
  });

  it('RELEASE of an included job gives the slot back for another request', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 2n * DOLLAR });
    await h.service.admit(ask('a'), NOW);
    expect((await h.service.admit(ask('b'), NOW)).outcome).toBe(Outcome.NEEDS_CONSENT);

    await h.service.settle(settle('a', Settle.RELEASE));

    expect((await h.service.admit(ask('b'), NOW)).outcome).toBe(Outcome.INCLUDED);
  });

  it('RELEASE of a paid job returns the dollar once, however often it is repeated', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('pay', true), NOW);
    expect(h.wallet.available).toBe(2n * DOLLAR);

    const first = await h.service.settle(settle('pay', Settle.RELEASE));
    const again = await h.service.settle(settle('pay', Settle.RELEASE));

    expect(first).toMatchObject({
      applied: true,
      state: State.RELEASED,
      refundedMicroUsd: 1_000_000,
    });
    expect(again).toMatchObject({ applied: false, refundedMicroUsd: 1_000_000 });
    expect(h.wallet.available).toBe(3n * DOLLAR);
    expect(h.credit.refund).toHaveBeenCalledTimes(1);
  });

  it('CONSUME of a paid job keeps the dollar and a later RELEASE returns nothing', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('pay', true), NOW);

    await h.service.settle(settle('pay', Settle.CONSUME));
    const late = await h.service.settle(settle('pay', Settle.RELEASE));

    expect(late).toMatchObject({ applied: false, state: State.CONSUMED, refundedMicroUsd: 0 });
    expect(h.wallet.available).toBe(2n * DOLLAR);
    expect(h.credit.refund).not.toHaveBeenCalled();
  });

  it('keeps the refund owed while a hold is still open, and pays it on the repeat', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('pay', true), NOW);
    h.setRefundPending(true);

    const pending = await h.service.settle(settle('pay', Settle.RELEASE));
    h.setRefundPending(false);
    const healed = await h.service.settle(settle('pay', Settle.RELEASE));

    expect(pending).toMatchObject({ applied: true, refundedMicroUsd: 0 });
    expect(healed).toMatchObject({ applied: false, refundedMicroUsd: 1_000_000 });
    expect(h.wallet.available).toBe(3n * DOLLAR);
  });

  it('settles an administrator job with no count and no money', async () => {
    const h = buildHarness({ role: 'ADMIN' as never });
    await h.service.admit(ask('adm'), NOW);

    const result = await h.service.settle(settle('adm', Settle.RELEASE));

    expect(result).toMatchObject({ applied: true, billing: 'EXEMPT', refundedMicroUsd: 0 });
    expect(h.usage.release).not.toHaveBeenCalled();
    expect(h.credit.refund).not.toHaveBeenCalled();
  });

  it("never touches another user's request: RELEASE says nothing held, CONSUME is a 404", async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.service.admit(ask('mine'), NOW);

    // Another user's key is, for that user, a request nobody holds anything for.
    expect(await h.service.settle(settle('mine', Settle.RELEASE, 'intruder'))).toMatchObject({
      applied: false,
      state: null,
    });
    await expect(
      h.service.settle(settle('mine', Settle.CONSUME, 'intruder')),
    ).rejects.toMatchObject({
      status: 404,
    });
    await expect(h.service.settle(settle('nope', Settle.CONSUME))).rejects.toMatchObject({
      status: 404,
    });
    expect(h.usages[0]?.state).toBe('RESERVED');
  });

  it('refuses to count a request that was only quoted, but lets it be released harmlessly', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 2n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('quoted'), NOW);

    await expect(h.service.settle(settle('quoted', Settle.CONSUME))).rejects.toMatchObject({
      status: 409,
      code: 'DEEP_RESEARCH_NOT_ADMITTED',
    });
    expect(await h.service.settle(settle('quoted', Settle.RELEASE))).toMatchObject({
      applied: false,
      state: State.QUOTED,
    });
  });

  it('keeps a long paid job settleable a day later: the dollar is charged at start, so no hold can be swept', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('long', true), NOW);
    vi.useFakeTimers().setSystemTime(new Date(NOW.getTime() + 25 * 60 * 60 * 1000));
    try {
      const result = await h.service.settle(settle('long', Settle.RELEASE));

      expect(result).toMatchObject({ applied: true, refundedMicroUsd: 1_000_000 });
      expect(h.wallet.available).toBe(3n * DOLLAR);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('DeepResearchAllowanceService.settle on a claim that never finished (crash recovery)', () => {
  const stale = (offsetMs: number) => new Date(NOW.getTime() - offsetMs);
  const pending = (h: ReturnType<typeof buildHarness>, billing: 'INCLUDED' | 'PAID', age: number) =>
    h.admissions.tryClaim({
      userId: 'u1',
      requestId: 'crash',
      billing,
      periodKey: '2026-12',
      size: 'STANDARD',
      priceMicroUsd: DOLLAR,
      now: stale(age),
    });

  it('says nothing held for a request it never saw, and does not invent a row', async () => {
    const h = buildHarness({ plan: { limit: 2 } });

    const result = await h.service.settle(settle('never-seen', Settle.RELEASE), NOW);

    expect(result).toEqual({
      applied: false,
      state: null,
      settlement: 'RELEASE',
      billing: null,
      refundedMicroUsd: 0,
      refundPending: false,
    });
    // A tombstone, not a hold: the key is burned (see the late-admit tests below).
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({ tombstone: true, state: 'RELEASED', featureUsageId: null });
    expect(h.usages).toHaveLength(0);
  });

  it('gives back the dollar when the charge landed and the process died before saving the answer', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await pending(h, 'PAID', 5 * 60_000);
    await h.credit.charge({ userId: 'u1', creditRequestId: 'dr:adm-1:0', priceMicroUsd: DOLLAR });
    expect(h.wallet.available).toBe(2n * DOLLAR);

    const result = await h.service.settle(settle('crash', Settle.RELEASE), NOW);
    const again = await h.service.settle(settle('crash', Settle.RELEASE), NOW);

    expect(result).toMatchObject({
      applied: true,
      state: State.RELEASED,
      refundedMicroUsd: 1_000_000,
    });
    expect(again).toMatchObject({
      applied: false,
      state: State.RELEASED,
      refundedMicroUsd: 1_000_000,
    });
    expect(h.wallet.available).toBe(3n * DOLLAR);
    expect(h.credit.refund).toHaveBeenCalledTimes(1);
  });

  it('gives back the slot when the hold landed and the process died before saving the answer', async () => {
    const h = buildHarness({ plan: { limit: 1 } });
    await pending(h, 'INCLUDED', 5 * 60_000);
    await h.usage.reserveWithinCaps({ userId: 'u1', requestId: 'crash', periodKey: '2026-12' }, [
      { limit: 1, where: { periodKey: '2026-12' } },
    ]);
    expect((await h.service.admit(ask('other'), NOW)).outcome).toBe(Outcome.REFUSED);

    const result = await h.service.settle(settle('crash', Settle.RELEASE), NOW);

    expect(result).toMatchObject({ applied: true, state: State.RELEASED });
    expect(h.usages[0]?.state).toBe('RELEASED');
    expect((await h.service.admit(ask('other'), NOW)).outcome).toBe(Outcome.INCLUDED);
  });

  it('refunds nothing when the claim died before it charged', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await pending(h, 'PAID', 5 * 60_000);

    const result = await h.service.settle(settle('crash', Settle.RELEASE), NOW);

    expect(result).toMatchObject({ applied: true, refundedMicroUsd: 0 });
    expect(h.wallet.available).toBe(3n * DOLLAR);
  });

  it('answers 409 and changes nothing while the claim is still young (its owner may be deciding)', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await pending(h, 'PAID', 5_000);

    await expect(h.service.settle(settle('crash', Settle.RELEASE), NOW)).rejects.toMatchObject({
      status: 409,
    });
    expect(h.rows[0]?.state).toBe(State.PENDING);
  });

  it('lets only one of two parallel RELEASE calls take a stale claim over, and refunds once', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await pending(h, 'PAID', 5 * 60_000);
    await h.credit.charge({ userId: 'u1', creditRequestId: 'dr:adm-1:0', priceMicroUsd: DOLLAR });

    const results = await Promise.all([
      h.service.settle(settle('crash', Settle.RELEASE), NOW),
      h.service.settle(settle('crash', Settle.RELEASE), NOW),
    ]);

    expect(results.filter((r) => r.applied)).toHaveLength(1);
    expect(h.wallet.available).toBe(3n * DOLLAR);
  });

  it('lets the same key be admitted afresh after a crash was released', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 3n * DOLLAR });
    await pending(h, 'PAID', 5 * 60_000);
    await h.credit.charge({ userId: 'u1', creditRequestId: 'dr:adm-1:0', priceMicroUsd: DOLLAR });
    await h.service.settle(settle('crash', Settle.RELEASE), NOW);

    const again = await h.service.admit(ask('crash'), NOW);

    expect(again.outcome).toBe(Outcome.INCLUDED);
    expect(h.wallet.available).toBe(3n * DOLLAR);
  });
});

describe('DeepResearchAllowanceService.snapshot and usageRow', () => {
  it('reports used, limit, remaining, price and credit for a counted plan', async () => {
    const h = buildHarness({ plan: { limit: 3, size: 'LARGE' }, creditMicroUsd: 2n * DOLLAR });
    await h.service.admit(ask('a'), NOW);

    const snap = await h.service.snapshot('u1', NOW);

    expect(snap).toMatchObject({
      size: 'LARGE',
      limit: 3,
      used: 1,
      remaining: 2,
      priceMicroUsd: 1_000_000,
      creditAvailableMicroUsd: 2_000_000,
      exempt: false,
      blockedBy: null,
    });
  });

  it('says NO_CREDIT_OR_LIMIT when the count is used and the credit is short', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 0n });
    await h.service.admit(ask('a'), NOW);

    expect((await h.service.snapshot('u1', NOW)).blockedBy).toBe('NO_CREDIT_OR_LIMIT');
  });

  it('says PLAN_OFF for a plan without it, and exempt with no numbers for an administrator', async () => {
    expect((await buildHarness({ plan: { limit: 0 } }).service.snapshot('u1', NOW)).blockedBy).toBe(
      'PLAN_OFF',
    );
    const admin = await buildHarness({ role: 'ADMIN' as never }).service.snapshot('u1', NOW);
    expect(admin).toMatchObject({ exempt: true, limit: null, remaining: null, blockedBy: null });
  });

  it('shapes the usage page row like the other metered features', async () => {
    const h = buildHarness({ plan: { limit: 5 } });
    await h.service.admit(ask('a'), NOW);

    // usageRow reads the real clock: without this the count is looked up in the month the suite happens to run in.
    vi.useFakeTimers().setSystemTime(NOW);
    try {
      expect(await h.service.usageRow('u1')).toEqual({
        feature: 'DEEP_RESEARCH',
        allowed: true,
        limit: 5,
        used: 1,
        remaining: 4,
        window: 'MONTH',
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
