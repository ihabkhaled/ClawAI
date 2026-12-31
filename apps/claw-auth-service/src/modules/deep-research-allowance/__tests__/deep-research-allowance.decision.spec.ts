// The decision order of ADR-307: administrator, plan, Free guards, included count, consent, credit.
import {
  DeepResearchSettlement,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchAdmissionReason as Reason,
  UserRole,
} from '@claw/shared-types';

import { AGE_KEY, ask, buildHarness, DOLLAR, NOW } from './deep-research-allowance.fixture';

describe('DeepResearchAllowanceService.admit: decision order', () => {
  it('exempts an administrator even when the plan is off, and never counts or charges', async () => {
    const h = buildHarness({ role: UserRole.ADMIN, plan: { limit: 0 }, creditMicroUsd: 0n });

    const result = await h.service.admit(ask('a1'), NOW);

    expect(result).toMatchObject({
      outcome: Outcome.EXEMPT,
      reason: null,
      limit: null,
      remaining: null,
    });
    expect(result.size).toBe('LARGE');
    expect(h.usage.reserveWithinCaps).not.toHaveBeenCalled();
    expect(h.credit.charge).not.toHaveBeenCalled();
  });

  it('refuses a plan switched off (0) with PLAN_OFF and holds nothing', async () => {
    const h = buildHarness({ plan: { limit: 0 }, creditMicroUsd: 5n * DOLLAR });

    const result = await h.service.admit(ask('r1', true), NOW);

    expect(result).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.PLAN_OFF, limit: 0 });
    expect(h.rows).toHaveLength(0);
    expect(h.credit.charge).not.toHaveBeenCalled();
  });

  it('refuses with PLAN_UNREADABLE when the plan row has no Deep research numbers', async () => {
    const h = buildHarness({ plan: { unreadable: true } });

    expect((await h.service.admit(ask('r1'), NOW)).reason).toBe(Reason.PLAN_UNREADABLE);
  });

  it.each([
    ['a negative count', { limit: -1 }],
    ['a fractional count', { limit: 2.5 }],
    ['an unknown size', { size: 'HUGE' }],
  ])('refuses with PLAN_UNREADABLE for %s', async (_name, plan) => {
    const h = buildHarness({ plan });

    expect((await h.service.admit(ask('r1'), NOW)).reason).toBe(Reason.PLAN_UNREADABLE);
  });

  it('applies the Free guards to a Free account: verified email first, then account age', async () => {
    const unverified = buildHarness({ plan: { isDefault: true }, emailVerified: false });
    expect((await unverified.service.admit(ask('r1'), NOW)).reason).toBe(Reason.EMAIL_NOT_VERIFIED);

    const tooNew = buildHarness({ plan: { isDefault: true }, accountAgeHours: 23.9 });
    expect((await tooNew.service.admit(ask('r1'), NOW)).reason).toBe(Reason.ACCOUNT_TOO_NEW);

    const exactly = buildHarness({ plan: { isDefault: true }, accountAgeHours: 24 });
    expect((await exactly.service.admit(ask('r1'), NOW)).outcome).toBe(Outcome.INCLUDED);
  });

  it('lets the admin turn the age check off (0) and move it', async () => {
    const off = buildHarness({
      plan: { isDefault: true },
      accountAgeHours: 0.1,
      settings: { [AGE_KEY]: 0 },
    });
    expect((await off.service.admit(ask('r1'), NOW)).outcome).toBe(Outcome.INCLUDED);

    const longer = buildHarness({
      plan: { isDefault: true },
      accountAgeHours: 30,
      settings: { [AGE_KEY]: 48 },
    });
    expect((await longer.service.admit(ask('r1'), NOW)).reason).toBe(Reason.ACCOUNT_TOO_NEW);
  });

  it('does not apply the Free guards to a paid plan', async () => {
    const h = buildHarness({
      plan: { isDefault: false, limit: 10 },
      emailVerified: false,
      accountAgeHours: 1,
    });

    expect((await h.service.admit(ask('r1'), NOW)).outcome).toBe(Outcome.INCLUDED);
  });

  it("gives a trial user Free's number and Free's guards, not the trialled plan's", async () => {
    const h = buildHarness({
      plan: { id: 'pro-trial', isTrial: true, limit: 20 },
      freePlan: { limit: 2 },
      emailVerified: false,
    });
    expect((await h.service.admit(ask('t1'), NOW)).reason).toBe(Reason.EMAIL_NOT_VERIFIED);

    const verified = buildHarness({
      plan: { id: 'pro-trial', isTrial: true, limit: 20 },
      freePlan: { limit: 2 },
    });
    const results = [];
    for (const id of ['t1', 't2', 't3']) results.push(await verified.service.admit(ask(id), NOW));
    expect(results.map((r) => r.outcome)).toEqual([
      Outcome.INCLUDED,
      Outcome.INCLUDED,
      Outcome.REFUSED,
    ]);
    expect(results[0]?.limit).toBe(2);
  });

  it('counts a user without an effective plan on the default plan', async () => {
    const h = buildHarness({ plan: { isDefault: true, limit: 1 } });
    h.plans.findEffectiveForUser.mockResolvedValue(null as never);

    expect((await h.service.admit(ask('r1'), NOW)).limit).toBe(5);
  });

  it('includes an unlimited plan with limit null and never refuses it', async () => {
    const h = buildHarness({ plan: { limit: null, size: 'LARGE' } });

    const results = [];
    for (let i = 0; i < 40; i += 1) results.push(await h.service.admit(ask(`r${String(i)}`), NOW));

    expect(results.every((r) => r.outcome === Outcome.INCLUDED)).toBe(true);
    expect(results.at(-1)).toMatchObject({ limit: null, remaining: null, used: 40, size: 'LARGE' });
  });

  it('answers INCLUDED while the count lasts and counts it, without touching credit', async () => {
    const h = buildHarness({ plan: { limit: 2 }, creditMicroUsd: 9n * DOLLAR });

    const first = await h.service.admit(ask('r1'), NOW);
    const second = await h.service.admit(ask('r2'), NOW);

    expect(first).toMatchObject({ outcome: Outcome.INCLUDED, used: 1, remaining: 1, limit: 2 });
    expect(second).toMatchObject({ outcome: Outcome.INCLUDED, used: 2, remaining: 0 });
    expect(h.credit.charge).not.toHaveBeenCalled();
    expect(h.credit.availableMicroUsd).not.toHaveBeenCalled();
    expect(h.wallet.available).toBe(9n * DOLLAR);
  });

  describe('when the count is used', () => {
    const used = async (credit: bigint) => {
      const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: credit });
      await h.service.admit(ask('first'), NOW);
      return h;
    };

    it('asks for consent when credit covers the price and the user has not confirmed', async () => {
      const h = await used(2n * DOLLAR);

      const result = await h.service.admit(ask('second'), NOW);

      expect(result).toMatchObject({
        outcome: Outcome.NEEDS_CONSENT,
        reason: null,
        priceMicroUsd: 1_000_000,
        creditAvailableMicroUsd: 2_000_000,
        remaining: 0,
      });
      expect(h.credit.charge).not.toHaveBeenCalled();
      expect(h.wallet.available).toBe(2n * DOLLAR);
    });

    it('charges the price when the user confirmed, and does not use an included slot', async () => {
      const h = await used(2n * DOLLAR);

      const result = await h.service.admit(ask('second', true), NOW);

      expect(result).toMatchObject({ outcome: Outcome.PAID, used: 1, remaining: 0 });
      expect(h.wallet.available).toBe(1n * DOLLAR);
      expect(h.usages).toHaveLength(1);
    });

    it('charges exactly the price when the credit equals it', async () => {
      const h = await used(DOLLAR);

      expect((await h.service.admit(ask('second', true), NOW)).outcome).toBe(Outcome.PAID);
      expect(h.wallet.available).toBe(0n);
    });

    it('refuses NO_CREDIT_OR_LIMIT when credit is below the price, confirmed or not', async () => {
      const h = await used(DOLLAR - 1n);

      for (const confirmed of [false, true]) {
        const result = await h.service.admit(ask('second', confirmed), NOW);
        expect(result).toMatchObject({
          outcome: Outcome.REFUSED,
          reason: Reason.NO_CREDIT_OR_LIMIT,
        });
      }
      expect(h.credit.charge).not.toHaveBeenCalled();
      expect(h.rows.filter((r) => r.requestId === 'second')).toHaveLength(0);
    });

    it('refuses when the wallet cannot pay at the moment of the charge', async () => {
      const h = await used(2n * DOLLAR);
      h.credit.charge.mockResolvedValueOnce(null);

      const result = await h.service.admit(ask('second', true), NOW);

      expect(result).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.NO_CREDIT_OR_LIMIT });
      expect(h.rows.find((r) => r.requestId === 'second')).toBeUndefined();
    });

    it('moves a consent request to PAID under the same id once the user confirms', async () => {
      const h = await used(2n * DOLLAR);
      expect((await h.service.admit(ask('second'), NOW)).outcome).toBe(Outcome.NEEDS_CONSENT);

      expect((await h.service.admit(ask('second', true), NOW)).outcome).toBe(Outcome.PAID);
      expect(h.rows.filter((r) => r.requestId === 'second')).toHaveLength(1);
    });

    it('asks again when the price rose after the user was shown it, and never charges more than shown', async () => {
      const h = await used(5n * DOLLAR);
      await h.service.admit(ask('second'), NOW);
      h.setSetting('auth.deepResearchOveragePriceMicroUsd', 2_000_000);

      const again = await h.service.admit(ask('second', true), NOW);

      expect(again).toMatchObject({ outcome: Outcome.NEEDS_CONSENT, priceMicroUsd: 2_000_000 });
      expect(h.wallet.available).toBe(5n * DOLLAR);
      // The user agrees to the new, shown price.
      const final = await h.service.admit(ask('second', true), NOW);
      expect(final.outcome).toBe(Outcome.PAID);
      expect(h.wallet.available).toBe(3n * DOLLAR);
    });

    it('charges the lower price when the price fell after the quote', async () => {
      const h = await used(5n * DOLLAR);
      await h.service.admit(ask('second'), NOW);
      h.setSetting('auth.deepResearchOveragePriceMicroUsd', 500_000);

      const result = await h.service.admit(ask('second', true), NOW);

      expect(result).toMatchObject({ outcome: Outcome.PAID, priceMicroUsd: 500_000 });
      expect(h.wallet.available).toBe(4_500_000n);
    });

    it('prefers a freed included slot over paying when a quoted request is confirmed later', async () => {
      const h = await used(2n * DOLLAR);
      await h.service.admit(ask('second'), NOW);
      await h.service.settle({
        userId: 'u1',
        requestId: 'first',
        settlement: DeepResearchSettlement.RELEASE,
      });

      const result = await h.service.admit(ask('second', true), NOW);

      expect(result.outcome).toBe(Outcome.INCLUDED);
      expect(h.wallet.available).toBe(2n * DOLLAR);
    });
  });

  it('starts a new month with a new count (UTC month rollover)', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 0n });
    const dec = new Date('2026-12-31T23:59:59.000Z');
    const jan = new Date('2027-01-01T00:00:00.000Z');
    expect((await h.service.admit(ask('d1'), dec)).outcome).toBe(Outcome.INCLUDED);
    expect((await h.service.admit(ask('d2'), dec)).outcome).toBe(Outcome.REFUSED);

    const next = await h.service.admit(ask('j1'), jan);

    expect(next).toMatchObject({ outcome: Outcome.INCLUDED, used: 1 });
  });

  it('reads the price from the registry setting on every decision', async () => {
    const h = buildHarness({ plan: { limit: 0 + 1 }, creditMicroUsd: 9n * DOLLAR });
    await h.service.admit(ask('a'), NOW);
    h.setSetting('auth.deepResearchOveragePriceMicroUsd', 3_000_000);

    expect((await h.service.admit(ask('b'), NOW)).priceMicroUsd).toBe(3_000_000);
  });

  describe('a price set on the plan (PLAN.md B2)', () => {
    it("quotes and charges the plan's own price, not the global one", async () => {
      const h = buildHarness({ plan: { limit: 1, price: 2_500_000 }, creditMicroUsd: 9n * DOLLAR });
      await h.service.admit(ask('a'), NOW);

      const asked = await h.service.admit(ask('b'), NOW);
      const paid = await h.service.admit(ask('b', true), NOW);

      expect(asked).toMatchObject({ outcome: Outcome.NEEDS_CONSENT, priceMicroUsd: 2_500_000 });
      expect(paid).toMatchObject({ outcome: Outcome.PAID, priceMicroUsd: 2_500_000 });
      expect(h.wallet.available).toBe(9n * DOLLAR - 2_500_000n);
    });

    it('falls back to the global setting when the plan has no price, and follows a change to it', async () => {
      const h = buildHarness({ plan: { limit: 1, price: null }, creditMicroUsd: 9n * DOLLAR });
      await h.service.admit(ask('a'), NOW);
      h.setSetting('auth.deepResearchOveragePriceMicroUsd', 1_750_000);

      expect((await h.service.admit(ask('b'), NOW)).priceMicroUsd).toBe(1_750_000);
    });

    it('ignores a price that is not a positive whole number rather than guessing', async () => {
      for (const price of [0, -5, 1.5]) {
        const h = buildHarness({ plan: { limit: 1, price }, creditMicroUsd: 9n * DOLLAR });
        await h.service.admit(ask('a'), NOW);

        expect((await h.service.admit(ask('b'), NOW)).priceMicroUsd).toBe(1_000_000);
      }
    });

    it("gives a trial Free's price, like Free's count", async () => {
      const h = buildHarness({
        plan: { limit: 20, isTrial: true, price: 4_000_000 },
        freePlan: { id: 'free', limit: 1, isDefault: true, price: 1_500_000 },
        creditMicroUsd: 9n * DOLLAR,
      });
      await h.service.admit(ask('a'), NOW);

      expect((await h.service.admit(ask('b'), NOW)).priceMicroUsd).toBe(1_500_000);
    });

    it('shows the plan price on the usage snapshot too', async () => {
      const h = buildHarness({ plan: { limit: 1, price: 2_500_000 }, creditMicroUsd: 9n * DOLLAR });

      expect((await h.service.snapshot('u1', NOW)).priceMicroUsd).toBe(2_500_000);
    });
  });

  it("answers 404 for an unknown user and treats one user's request id as that user's own", async () => {
    const h = buildHarness({ plan: { limit: 5 } });
    await expect(h.service.admit(ask('r1', false, 'ghost'), NOW)).rejects.toMatchObject({
      status: 404,
    });

    await h.service.admit(ask('shared'), NOW);
    const other = await h.service.admit(ask('shared', false, 'u2'), NOW);

    expect(other).toMatchObject({ outcome: Outcome.INCLUDED, used: 1 });
    expect(h.rows.map((r) => r.userId).sort()).toEqual(['u1', 'u2']);
  });
});

// A count of 0 is the plan's off switch. It is read before anything else a user can influence.
describe('a plan with 0 included jobs is switched off (DR-101)', () => {
  const switchedOff = {
    id: 'plan-1',
    isDefault: false,
    isTrial: false,
    deepResearchJobsPerMonth: 0,
    deepResearchJobSize: 'STANDARD',
  };

  it('answers PLAN_OFF before the Free guards, whatever credit the account has', async () => {
    const h = buildHarness({
      plan: { isDefault: true, limit: 0 },
      emailVerified: false,
      accountAgeHours: 1,
      creditMicroUsd: 9n * DOLLAR,
    });

    const result = await h.service.admit(ask('r1', true), NOW);

    expect(result).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.PLAN_OFF });
    expect(h.rows).toHaveLength(0);
    expect(h.wallet.available).toBe(9n * DOLLAR);
  });

  it('switches a trial off when the Free count is 0, whatever the trialled plan includes', async () => {
    const h = buildHarness({
      plan: { id: 'pro-trial', isTrial: true, limit: 20 },
      freePlan: { limit: 0 },
      creditMicroUsd: 9n * DOLLAR,
    });

    expect((await h.service.admit(ask('t1', true), NOW)).reason).toBe(Reason.PLAN_OFF);
  });

  it('shows PLAN_OFF on the usage snapshot even with credit', async () => {
    const h = buildHarness({ plan: { limit: 0 }, creditMicroUsd: 9n * DOLLAR });

    expect(await h.service.snapshot('u1', NOW)).toMatchObject({
      limit: 0,
      blockedBy: Reason.PLAN_OFF,
    });
  });

  it('keeps and settles a job admitted before the plan was switched off, and refuses the next', async () => {
    const h = buildHarness({ plan: { limit: 2 } });
    await h.service.admit(ask('r1'), NOW);
    h.plans.findEffectiveForUser.mockResolvedValue(switchedOff as never);

    const replay = await h.service.admit(ask('r1'), NOW);
    const next = await h.service.admit(ask('r2'), NOW);
    const settled = await h.service.settle(
      { userId: 'u1', requestId: 'r1', settlement: DeepResearchSettlement.CONSUME },
      NOW,
    );

    expect(replay).toMatchObject({ outcome: Outcome.INCLUDED, limit: 0 });
    expect(next).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.PLAN_OFF });
    expect(settled).toMatchObject({ applied: true, state: 'CONSUMED' });
  });
});
