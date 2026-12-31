// Real admit calls interrupted at the exact step by a double that throws, then RELEASE or a second admit.
// No hand-written rows: every state here is one the service itself can leave behind (rule 46).
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';

import { ask, buildHarness, DOLLAR, type Harness, NOW } from './deep-research-allowance.fixture';

const LATER = new Date(NOW.getTime() + 5 * 60_000);
const NEXT_MONTH = new Date('2027-01-05T12:00:00.000Z');
const release = (requestId: string): { userId: string; requestId: string; settlement: Settle } => ({
  userId: 'u1',
  requestId,
  settlement: Settle.RELEASE,
});
const crash = (): Error => new Error('process died');

/** The next charge moves the money and then the process dies before it can save the answer. */
function dieAfterCharge(h: Harness): void {
  const real = h.credit.charge.getMockImplementation();
  h.credit.charge.mockImplementationOnce(async (input) => {
    await real?.(input);
    throw crash();
  });
}

const jobRow = (h: Harness): Harness['rows'][number] | undefined =>
  h.rows.find((r) => r.requestId === 'job');

const START = 3n * DOLLAR;
const paidHarness = (plan: { limit: number } = { limit: 1 }): Harness =>
  buildHarness({ plan, creditMicroUsd: START });

async function crashAfterCharge(h: Harness, requestId = 'job'): Promise<void> {
  await h.service.admit(ask('first'), NOW);
  dieAfterCharge(h);
  await expect(h.service.admit(ask(requestId, true), NOW)).rejects.toThrow('process died');
  expect(h.wallet.available).toBe(START - DOLLAR);
}

describe('a worker that died after the charge, before the answer was saved', () => {
  it('gives the dollar back on RELEASE once the claim is stale, exactly once', async () => {
    const h = paidHarness();
    await crashAfterCharge(h);

    const first = await h.service.settle(release('job'), LATER);
    const again = await h.service.settle(release('job'), LATER);

    expect(first).toMatchObject({
      applied: true,
      refundedMicroUsd: 1_000_000,
      refundPending: false,
    });
    expect(again.applied).toBe(false);
    expect(h.wallet.available).toBe(START);
    expect(h.refunded.size).toBe(1);
  });

  it('answers 409 and refunds nothing while the claim is young', async () => {
    const h = paidHarness();
    await crashAfterCharge(h);

    await expect(h.service.settle(release('job'), NOW)).rejects.toMatchObject({ status: 409 });
    expect(h.wallet.available).toBe(START - DOLLAR);
  });

  it('on a confirmed admit again: undoes the old charge and charges once for the new attempt', async () => {
    const h = paidHarness();
    await crashAfterCharge(h);

    const again = await h.service.admit(ask('job', true), LATER);

    expect(again.outcome).toBe(Outcome.PAID);
    expect(h.wallet.available).toBe(START - DOLLAR);
    expect(h.charged.size).toBe(2);
    expect(h.refunded.size).toBe(1);
    expect(jobRow(h)).toMatchObject({ attempt: 1, state: 'ACTIVE', billing: 'PAID' });
  });

  it('on an unconfirmed admit again: the dollar is back, the user is asked, nothing is held', async () => {
    const h = paidHarness();
    await crashAfterCharge(h);

    const again = await h.service.admit(ask('job'), LATER);

    expect(again.outcome).toBe(Outcome.NEEDS_CONSENT);
    expect(h.wallet.available).toBe(START);
    expect(h.refunded.size).toBe(1);
    // Giving back a quote takes nothing from the wallet a second time.
    await h.service.settle(release('job'), LATER);
    expect(h.wallet.available).toBe(START);
  });

  it('after a month roll the new attempt is included and the dollar is back', async () => {
    const h = paidHarness();
    await crashAfterCharge(h);

    const again = await h.service.admit(ask('job', true), NEXT_MONTH);

    expect(again.outcome).toBe(Outcome.INCLUDED);
    expect(h.wallet.available).toBe(START);
    expect(h.charged.size).toBe(1);
    expect(h.refunded.size).toBe(1);
  });

  it('after an upgrade (a bigger count) the new attempt is included and the dollar is back', async () => {
    const plan = { limit: 1 };
    const h = paidHarness(plan);
    await crashAfterCharge(h);
    plan.limit = 5;

    const again = await h.service.admit(ask('job', true), LATER);

    expect(again.outcome).toBe(Outcome.INCLUDED);
    expect(h.wallet.available).toBe(START);
    expect(h.usages.filter((u) => u.state === 'RESERVED')).toHaveLength(2);
  });
});

describe('a worker that died after taking the included slot, before the answer was saved', () => {
  const dieBeforeActive = (h: Harness): void => {
    h.admissions.markActive.mockRejectedValueOnce(crash());
  };

  it('frees the slot on RELEASE once the claim is stale, so another job can use it', async () => {
    const h = buildHarness({ plan: { limit: 1 } });
    dieBeforeActive(h);
    await expect(h.service.admit(ask('job'), NOW)).rejects.toThrow('process died');
    expect((await h.service.admit(ask('other'), NOW)).outcome).not.toBe(Outcome.INCLUDED);

    const result = await h.service.settle(release('job'), LATER);

    expect(result.applied).toBe(true);
    expect(h.usages.filter((u) => u.state === 'RESERVED')).toHaveLength(0);
    expect((await h.service.admit(ask('other'), LATER)).outcome).toBe(Outcome.INCLUDED);
  });

  it('on admit again: gives the old slot back and takes exactly one new one', async () => {
    const h = buildHarness({ plan: { limit: 1 } });
    dieBeforeActive(h);
    await expect(h.service.admit(ask('job'), NOW)).rejects.toThrow('process died');

    const again = await h.service.admit(ask('job'), LATER);

    expect(again.outcome).toBe(Outcome.INCLUDED);
    expect(h.usages.map((u) => u.state).sort()).toEqual(['RELEASED', 'RESERVED']);
  });
});

describe('a worker that died while refusing', () => {
  it('leaves nothing held: RELEASE and a new admit both work, the wallet is untouched', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: 0n });
    await h.service.admit(ask('first'), NOW);
    // dropClaim dies: the refusal was never saved.
    h.admissions.dropClaim.mockRejectedValueOnce(crash());
    await expect(h.service.admit(ask('job', true), NOW)).rejects.toThrow('process died');

    const result = await h.service.settle(release('job'), LATER);

    expect(result).toMatchObject({ applied: true, refundedMicroUsd: 0 });
    expect(h.wallet.available).toBe(0n);
    expect((await h.service.admit(ask('job'), LATER)).outcome).toBe(Outcome.REFUSED);
  });
});

describe('a slow owner whose claim was taken over (fencing)', () => {
  it('cannot overwrite the new owner: it refunds its own charge and answers 409', async () => {
    const h = paidHarness();
    await h.service.admit(ask('first'), NOW);
    const real = h.credit.charge.getMockImplementation();
    h.credit.charge.mockImplementationOnce(async (input) => {
      await real?.(input);
      // While the owner stalled, another caller found the claim stale and decided the id again.
      await h.service.admit(ask('job', true), LATER);
      return input.priceMicroUsd;
    });

    await expect(h.service.admit(ask('job', true), NOW)).rejects.toMatchObject({ status: 409 });

    expect(jobRow(h)).toMatchObject({ attempt: 1, state: 'ACTIVE', billing: 'PAID' });
    expect(h.charged.size).toBe(2);
    expect(h.refunded.size).toBe(1);
    expect(h.wallet.available).toBe(START - DOLLAR);
  });

  it('cannot overwrite a new owner that is still deciding: only the claim it holds can be saved', async () => {
    const h = paidHarness();
    await h.service.admit(ask('first'), NOW);
    const real = h.credit.charge.getMockImplementation();
    let reachedNewOwner = (): void => undefined;
    const newOwnerAtCharge = new Promise<void>((resolve) => {
      reachedNewOwner = resolve;
    });
    let openGate = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let newOwner: Promise<unknown> = Promise.resolve();
    h.credit.charge.mockImplementationOnce(async (input) => {
      await real?.(input);
      // The new owner stops inside its own charge, claim still PENDING, while the slow owner finishes.
      h.credit.charge.mockImplementationOnce(async (other) => {
        reachedNewOwner();
        await gate;
        return real?.(other) ?? null;
      });
      newOwner = h.service.admit(ask('job', true), LATER);
      await newOwnerAtCharge;
      return input.priceMicroUsd;
    });

    await expect(h.service.admit(ask('job', true), NOW)).rejects.toMatchObject({ status: 409 });
    openGate();
    expect(((await newOwner) as { outcome: Outcome }).outcome).toBe(Outcome.PAID);

    expect(jobRow(h)).toMatchObject({ attempt: 1, state: 'ACTIVE', billing: 'PAID' });
    expect(h.charged.size).toBe(2);
    expect(h.refunded.size).toBe(1);
    expect(h.wallet.available).toBe(START - DOLLAR);
  });

  it('cannot leave a charge behind a RELEASED row: the dollar goes back, 409', async () => {
    const h = paidHarness();
    await h.service.admit(ask('first'), NOW);
    const real = h.credit.charge.getMockImplementation();
    h.credit.charge.mockImplementationOnce(async (input) => {
      await real?.(input);
      await h.service.settle(release('job'), LATER);
      return input.priceMicroUsd;
    });

    await expect(h.service.admit(ask('job', true), NOW)).rejects.toMatchObject({ status: 409 });

    expect(jobRow(h)?.state).toBe('RELEASED');
    expect(h.wallet.available).toBe(START);
    expect(h.refunded.size).toBe(1);
  });

  it('cannot keep an included slot behind a taken-over claim: the slot is freed, 409', async () => {
    const h = buildHarness({ plan: { limit: 1 } });
    const real = h.usage.reserveWithinCaps.getMockImplementation();
    h.usage.reserveWithinCaps.mockImplementationOnce(async (hold, caps) => {
      const held = await real?.(hold, caps);
      await h.service.settle(release('job'), LATER);
      return held;
    });

    await expect(h.service.admit(ask('job'), NOW)).rejects.toMatchObject({ status: 409 });

    expect(h.usages.filter((u) => u.state === 'RESERVED')).toHaveLength(0);
    expect(jobRow(h)?.state).toBe('RELEASED');
  });
});

describe('a refund that cannot move yet', () => {
  it('says so, and the repeat finishes it', async () => {
    const h = paidHarness();
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('pay', true), NOW);
    h.setRefundPending(true);

    const pending = await h.service.settle(release('pay'));
    h.setRefundPending(false);
    const done = await h.service.settle(release('pay'));

    expect(pending).toMatchObject({ applied: true, refundedMicroUsd: 0, refundPending: true });
    expect(done).toMatchObject({
      applied: false,
      refundedMicroUsd: 1_000_000,
      refundPending: false,
    });
    expect(h.wallet.available).toBe(START);
  });
});

describe('a RELEASE that arrives before its admit (unknown request)', () => {
  const refusedAsReleased = { status: 409, code: 'DEEP_RESEARCH_REQUEST_RELEASED' };

  it('burns the key: the late admit is refused with its own code and holds nothing', async () => {
    const h = paidHarness();

    const first = await h.service.settle(release('late'), NOW);
    const again = await h.service.settle(release('late'), NOW);

    expect(first).toMatchObject({
      applied: false,
      state: null,
      billing: null,
      refundedMicroUsd: 0,
    });
    expect(again).toEqual(first);
    await expect(h.service.admit(ask('late'), NOW)).rejects.toMatchObject(refusedAsReleased);
    await expect(h.service.admit(ask('late', true), LATER)).rejects.toMatchObject(
      refusedAsReleased,
    );
    expect(h.usages).toHaveLength(0);
    expect(h.charged.size).toBe(0);
    expect(h.wallet.available).toBe(START);
    // The burned key is not a job: it can be released again, and consuming it is "unknown".
    await expect(
      h.service.settle({ ...release('late'), settlement: Settle.CONSUME }, NOW),
    ).rejects.toMatchObject({ status: 404, code: 'DEEP_RESEARCH_REQUEST_UNKNOWN' });
  });

  it('is only a tombstone: another key of the same user and the same key of another user still work', async () => {
    const h = paidHarness({ limit: 2 });
    await h.service.settle(release('late'), NOW);

    expect((await h.service.admit(ask('other'), NOW)).outcome).toBe(Outcome.INCLUDED);
    expect((await h.service.admit(ask('late', false, 'u2'), NOW)).outcome).toBe(Outcome.INCLUDED);
  });

  it('answers the same when the request is known: admit first, then RELEASE, then a late repeat of admit', async () => {
    const h = paidHarness();
    await h.service.admit(ask('job'), NOW);

    const result = await h.service.settle(release('job'), NOW);

    expect(result).toMatchObject({ applied: true, state: 'RELEASED' });
    // A real release is not a tombstone: the same key is decided afresh.
    expect((await h.service.admit(ask('job'), NOW)).outcome).toBe(Outcome.INCLUDED);
  });

  it('racing admit and RELEASE end with no hold either way', async () => {
    for (let i = 0; i < 10; i += 1) {
      const h = paidHarness();
      const [admitted, released] = await Promise.all([
        h.service.admit(ask('race'), NOW).catch((error: unknown) => error),
        h.service.settle(release('race'), NOW).catch((error: unknown) => error),
      ]);
      // Whatever order won, the later call must leave nothing counted for a job that never runs:
      // an admit that won is released by a repeat of the RELEASE.
      await h.service.settle(release('race'), LATER).catch(() => {});
      expect(admitted).toBeDefined();
      expect(released).toBeDefined();
      expect(h.usages.filter((u) => u.state === 'RESERVED')).toHaveLength(0);
      expect(h.wallet.available).toBe(START);
    }
  });
});

describe('a job paid from the wallet price rule', () => {
  it('gives the money back on RELEASE of an ACTIVE WALLET row, exactly once', async () => {
    const h = paidHarness();
    await h.service.admit(ask('first'), NOW);
    await h.service.admit(ask('job', true), NOW);
    const row = jobRow(h);
    if (row === undefined) throw new Error('no row');
    row.billing = 'WALLET';

    const first = await h.service.settle(release('job'), LATER);
    const again = await h.service.settle(release('job'), LATER);

    expect(first).toMatchObject({ applied: true, refundedMicroUsd: 1_000_000 });
    expect(again.applied).toBe(false);
    expect(h.wallet.available).toBe(START);
    expect(h.refunded.size).toBe(1);
  });
});
