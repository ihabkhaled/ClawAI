import { PaygSurface } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightMeterUnavailableError } from '../errors/highlight-meter-unavailable.error';
import {
  analysisCharge,
  highlightBillingHarness,
} from './helpers/highlight-billing-harness.helper';

let harness: ReturnType<typeof highlightBillingHarness>;

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob();
  vi.stubGlobal('fetch', harness.auth.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const charged = (): bigint => harness.db.job()['chargedMicroUsd'] as bigint;
const openRows = (): number =>
  harness.db.reservations.rows.filter((row) => row['settledAt'] === null).length;

describe('why a replay needs the ledger', () => {
  it('auth takes a NEW hold for a settled requestId, so two blind charges pay twice', async () => {
    const input = {
      userId: 'user1',
      requestId: 'hl:job1:analysis:0-600',
      provider: 'CLAW_HIGHLIGHTS',
      model: 'highlight-studio',
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      promptTokens: 0,
      requestedMaxOutputTokens: 1,
      fixedCostMicroUsd: 100,
    };
    const usage = {
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const hold = await harness.meter.reserve(input);
      await harness.meter.finalize(hold, usage, { fixedCostMicroUsd: 100 });
    }
    expect(harness.auth.holds).toHaveLength(2);
    expect(harness.auth.paidMicroUsd()).toBe(200);
  });
});

describe('withFixedCharge: a replay after finalize or release cannot double charge', () => {
  it('charges once: hold, work, ledger row, finalize, counter', async () => {
    const outcome = await harness.billing.withFixedCharge(analysisCharge(), async () => 'done');
    expect(outcome).toEqual({
      kind: HighlightChargeOutcomeKind.COMPLETED,
      value: 'done',
      chargedMicroUsd: 120_000n,
    });
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(harness.auth.requests[0]?.body).toMatchObject({
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      requestId: 'hl:job1:analysis:0-600',
      fixedCostMicroUsd: 120_000,
      promptTokens: 0,
    });
    expect(harness.db.charges.rows).toHaveLength(1);
    expect(charged()).toBe(120_000n);
    expect(openRows()).toBe(0);
    expect(harness.db.owed.rows).toMatchObject([{ outcome: 'COLLECTED' }]);
  });

  it('replay after FINALIZE: the work runs again, no hold, no charge', async () => {
    await harness.billing.withFixedCharge(analysisCharge(), async () => 'first');
    const work = vi.fn(async () => 'second');
    const outcome = await harness.billing.withFixedCharge(analysisCharge(), work);
    expect(work).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ value: 'second', chargedMicroUsd: 0n });
    expect(harness.auth.holds).toHaveLength(1);
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(charged()).toBe(120_000n);
  });

  it('replay after RELEASE (the work threw): charged exactly once in the end', async () => {
    await expect(
      harness.billing.withFixedCharge(analysisCharge(), async () => {
        throw new Error('render failed');
      }),
    ).rejects.toThrow('render failed');
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(harness.auth.holds[0]?.state).toBe('RELEASED');
    expect(charged()).toBe(0n);
    expect(openRows()).toBe(0);

    await harness.billing.withFixedCharge(analysisCharge(), async () => 'ok');
    await harness.billing.withFixedCharge(analysisCharge(), async () => 'ok again');
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(charged()).toBe(120_000n);
    expect(harness.db.charges.rows).toHaveLength(1);
  });

  it('a crash after the ledger row and before finalize: the replay settles that same hold', async () => {
    harness.auth.failFinalize = 99;
    await harness.billing.withFixedCharge(analysisCharge(), async () => 'lost finalize');
    expect(harness.auth.openHolds()).toHaveLength(1);
    // Delivered and not collected: it stays owed, so it is collected even with no replay.
    expect(harness.db.owed.rows).toMatchObject([
      { chargeKey: 'hl:job1:analysis:0-600', microUsd: 120_000n, settledAt: null },
    ]);
    harness.auth.failFinalize = 0;

    await harness.billing.withFixedCharge(analysisCharge(), async () => 'replay');
    expect(harness.auth.holds).toHaveLength(1);
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(charged()).toBe(120_000n);
    expect(harness.db.owed.rows).toMatchObject([{ outcome: 'COLLECTED' }]);
  });

  it('retries a finalize that got no answer, and settles once', async () => {
    harness.auth.failFinalize = 2;
    await harness.billing.withFixedCharge(analysisCharge(), async () => 'ok');
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(harness.auth.holds).toHaveLength(1);
  });

  it('a crash between the hold and the ledger: recovery releases it and the retry charges once', async () => {
    // The dead holder's persisted state: an open row and its open auth hold.
    const hold = await harness.meter.reserve({
      userId: 'user1',
      requestId: 'hl:job1:analysis:0-600',
      provider: 'CLAW_HIGHLIGHTS',
      model: 'highlight-studio',
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      promptTokens: 0,
      requestedMaxOutputTokens: 1,
      fixedCostMicroUsd: 120_000,
    });
    harness.db.reservations.insert({
      jobId: 'job1',
      userId: 'user1',
      kind: 'FIXED',
      reservationKey: 'hl:job1:analysis:0-600',
      activeKey: 'hl:job1:analysis:0-600',
      generation: 1,
      reservedMicroUsd: 120_000n,
      paygReservationId: hold.reservationId,
    });
    harness.db.setJob({ generation: 2 });

    await harness.billing.withFixedCharge(analysisCharge(), async () => 'ok');
    expect(harness.auth.holds.map((row) => row.state)).toEqual(['RELEASED', 'FINALIZED']);
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(charged()).toBe(120_000n);
    expect(openRows()).toBe(0);
  });

  it('a commit whose answer is lost is read back from the ledger and settled once', async () => {
    harness.db.loseNextCommitAnswer = true;
    const outcome = await harness.billing.withFixedCharge(analysisCharge(), async () => 'ok');
    expect(outcome).toMatchObject({ chargedMicroUsd: 120_000n });
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(charged()).toBe(120_000n);
    expect(harness.db.charges.rows).toHaveLength(1);
  });

  it('work that outlives the hold takes a fresh one instead of finalizing a reclaimed one', async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    await harness.billing.withFixedCharge(analysisCharge(), async () => {
      clock.mockReturnValue(start + 16 * 60_000);
      harness.auth.sweep();
      return 'slow';
    });
    expect(harness.auth.holds.map((row) => row.state)).toEqual(['RELEASED', 'FINALIZED']);
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
    expect(charged()).toBe(120_000n);
  });

  it('two holders of one key at once: one runs, the other is refused, one charge', async () => {
    let release: (value: string) => void = vi.fn();
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    const first = harness.billing.withFixedCharge(analysisCharge(), async () => {
      await gate;
      return 'first';
    });
    await vi.waitFor(() => expect(harness.auth.openHolds()).toHaveLength(1));
    const second = vi.fn(async () => 'second');
    await expect(harness.billing.withFixedCharge(analysisCharge(), second)).rejects.toThrow(
      'HIGHLIGHT_INVALID_STATE',
    );
    release('go');
    await first;
    expect(second).not.toHaveBeenCalled();
    expect(harness.auth.paidMicroUsd()).toBe(120_000);
  });

  it('a holder whose lease moved on during the work charges nothing', async () => {
    await expect(
      harness.billing.withFixedCharge(analysisCharge(), async () => {
        harness.db.setJob({ generation: 2 });
        return 'stale';
      }),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(harness.auth.openHolds()).toHaveLength(0);
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(charged()).toBe(0n);
  });

  it('an aborted signal releases the hold and charges nothing', async () => {
    const abort = new AbortController();
    await expect(
      harness.billing.withFixedCharge(analysisCharge({ signal: abort.signal }), async () => {
        abort.abort(new Error('cancelled'));
        return 'late';
      }),
    ).rejects.toThrow('cancelled');
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(openRows()).toBe(0);
  });
});

describe('withFixedCharge: only the share that was delivered is due', () => {
  /** The amounts auth really took, from its holds. */
  const authCharged = (): number[] =>
    harness.auth.holds
      .filter((hold) => hold.state === 'FINALIZED')
      .map((hold) => hold.chargedMicroUsd);

  it('holds the full price and settles, records and counts what is due', async () => {
    const outcome = await harness.billing.withFixedCharge(
      analysisCharge(),
      async () => 7,
      (delivered) => BigInt(delivered) * 10_000n,
    );

    expect(outcome).toMatchObject({ value: 7, chargedMicroUsd: 70_000n });
    expect(harness.auth.holds[0]?.heldMicroUsd).toBe(120_000);
    expect(authCharged()).toEqual([70_000]);
    expect(harness.db.charges.rows[0]?.['microUsd']).toBe(70_000n);
    expect(charged()).toBe(70_000n);
    expect(openRows()).toBe(0);
  });

  it.each([
    ['more than the price', 500_000n, 120_000n],
    ['less than nothing', -1n, 0n],
    ['nothing', 0n, 0n],
  ])('keeps a due of %s inside the held price', async (_name, due, expected) => {
    const outcome = await harness.billing.withFixedCharge(
      analysisCharge(),
      async () => 'x',
      () => due,
    );

    expect(outcome).toMatchObject({ chargedMicroUsd: expected });
    expect(authCharged()).toEqual([Number(expected)]);
    expect(charged()).toBe(expected);
    expect(openRows()).toBe(0);
  });

  it('gives the hold back and charges nothing when the due cannot be worked out', async () => {
    await expect(
      harness.billing.withFixedCharge(
        analysisCharge(),
        async () => 'x',
        () => {
          throw new RangeError('no due');
        },
      ),
    ).rejects.toThrow(RangeError);

    expect(harness.auth.holds[0]?.state).toBe('RELEASED');
    expect(charged()).toBe(0n);
    expect(openRows()).toBe(0);
  });

  it('a replay charges nothing more, whatever is due the second time', async () => {
    await harness.billing.withFixedCharge(
      analysisCharge(),
      async () => 'x',
      () => 90_000n,
    );
    const again = await harness.billing.withFixedCharge(
      analysisCharge(),
      async () => 'x',
      () => 120_000n,
    );

    expect(again).toMatchObject({ chargedMicroUsd: 0n });
    expect(charged()).toBe(90_000n);
    expect(authCharged()).toEqual([90_000]);
  });

  it('a zero price stays zero', async () => {
    const outcome = await harness.billing.withFixedCharge(
      analysisCharge({ amountMicroUsd: 0n }),
      async () => 'x',
      () => 5n,
    );

    expect(outcome).toMatchObject({ chargedMicroUsd: 0n });
    expect(charged()).toBe(0n);
  });
});

describe('withFixedCharge: refusals, caps and free units', () => {
  it('pauses for credit without running the work when the wallet refuses', async () => {
    harness.auth.balanceMicroUsd = 10;
    const work = vi.fn(async () => 'x');
    await expect(harness.billing.withFixedCharge(analysisCharge(), work)).resolves.toEqual({
      kind: HighlightChargeOutcomeKind.PAUSED,
      reason: 'CREDITS',
    });
    expect(work).not.toHaveBeenCalled();
    expect(openRows()).toBe(0);
    expect(charged()).toBe(0n);
  });

  it('pauses at the approved cap before asking auth', async () => {
    harness.db.setJob({ chargedMicroUsd: 900_000n });
    const work = vi.fn(async () => 'x');
    await expect(harness.billing.withFixedCharge(analysisCharge(), work)).resolves.toEqual({
      kind: HighlightChargeOutcomeKind.PAUSED,
      reason: 'APPROVED_CAP',
    });
    expect(work).not.toHaveBeenCalled();
    expect(harness.auth.requests).toHaveLength(0);
  });

  it('a meter outage is a retry, never a pause or free work', async () => {
    harness.auth.down = true;
    const work = vi.fn(async () => 'x');
    const outcome = harness.billing.withFixedCharge(analysisCharge(), work);
    await expect(outcome).rejects.toBeInstanceOf(HighlightMeterUnavailableError);
    await expect(outcome).rejects.toMatchObject({ code: 'HIGHLIGHT_BILLING_UNAVAILABLE' });
    expect(work).not.toHaveBeenCalled();
    expect(openRows()).toBe(0);
  });

  it('a zero price (free plan) takes no hold and records a zero row once', async () => {
    const free = analysisCharge({ amountMicroUsd: 0n });
    await harness.billing.withFixedCharge(free, async () => 'a');
    await harness.billing.withFixedCharge(free, async () => 'b');
    expect(harness.auth.requests).toHaveLength(0);
    expect(harness.db.charges.rows).toHaveLength(1);
    expect(charged()).toBe(0n);
  });

  it('an unmetered caller (administrator) moves no money and the ledger says zero', async () => {
    harness.auth.unmetered = true;
    const outcome = await harness.billing.withFixedCharge(analysisCharge(), async () => 'a');
    expect(outcome).toMatchObject({ chargedMicroUsd: 0n });
    expect(harness.db.charges.rows[0]?.['microUsd']).toBe(0n);
    expect(charged()).toBe(0n);
  });

  it('refuses a key another job already charged', async () => {
    await harness.billing.withFixedCharge(analysisCharge(), async () => 'a');
    await expect(
      harness.billing.withFixedCharge(analysisCharge({ userId: 'user2' }), async () => 'b'),
    ).rejects.toThrow('HIGHLIGHT_INVALID_STATE');
  });

  it('refuses an amount above the per-hold ceiling', async () => {
    await expect(
      harness.billing.withFixedCharge(
        analysisCharge({ amountMicroUsd: 100_000_001n }),
        async () => 'a',
      ),
    ).rejects.toThrow(RangeError);
  });
});
