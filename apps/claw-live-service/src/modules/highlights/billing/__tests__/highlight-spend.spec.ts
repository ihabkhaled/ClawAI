import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightSpendOutcomeKind } from '../../contracts/enums/highlight-spend-outcome-kind.enum';
import type { HighlightSpendTicket } from '../../contracts/types/highlight-charge.types';
import { highlightBillingHarness } from './helpers/highlight-billing-harness.helper';

let harness: ReturnType<typeof highlightBillingHarness>;

beforeEach(() => {
  harness = highlightBillingHarness();
  harness.db.addJob({ approvedMaxMicroUsd: 1000n });
  vi.stubGlobal('fetch', harness.auth.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function ticket(requestId: string, max: bigint): Promise<HighlightSpendTicket> {
  const reservation = await harness.billing.reserveModelSpend('job1', requestId, max);
  if (reservation.kind !== HighlightSpendOutcomeKind.RESERVED) throw new Error('paused');
  return reservation.ticket;
}

const charged = (): bigint => harness.db.job()['chargedMicroUsd'] as bigint;

describe('reserveSpend: one persisted row per open reservation', () => {
  it('concurrent reservations never pass the approved maximum together', async () => {
    const results = await Promise.all(
      ['a', 'b', 'c'].map((id) => harness.billing.reserveModelSpend('job1', id, 400n)),
    );
    expect(results.filter((r) => r.kind === HighlightSpendOutcomeKind.RESERVED)).toHaveLength(2);
    expect(results.filter((r) => r.kind === HighlightSpendOutcomeKind.PAUSED)).toEqual([
      { kind: HighlightSpendOutcomeKind.PAUSED, reason: 'APPROVED_CAP' },
    ]);
    expect(harness.db.reservations.rows).toHaveLength(2);
  });

  it('allows exactly the approved maximum', async () => {
    await expect(harness.billing.reserveSpend('job1', 1000n)).resolves.toMatchObject({
      kind: HighlightSpendOutcomeKind.RESERVED,
    });
    await expect(harness.billing.reserveSpend('job1', 1n)).resolves.toMatchObject({
      kind: HighlightSpendOutcomeKind.PAUSED,
    });
  });

  it('settles once: a repeat returns the same figure and counts nothing twice', async () => {
    const first = await ticket('a', 400n);
    await expect(harness.billing.settleSpend(first, 150n)).resolves.toBe(150n);
    await expect(harness.billing.settleSpend(first, null)).resolves.toBe(150n);
    await expect(harness.billing.settleSpend(first, 999n)).resolves.toBe(150n);
    expect(charged()).toBe(150n);
    expect(harness.db.charges.rows).toHaveLength(1);
    expect(harness.db.charges.rows[0]).toMatchObject({
      idempotencyKey: `a#${first.ticketId}`,
      kind: 'MODEL',
      microUsd: 150n,
    });
  });

  it('counts an undisclosed cost at the reserved maximum, and a certain zero as zero', async () => {
    await expect(harness.billing.settleSpend(await ticket('a', 400n), null)).resolves.toBe(400n);
    await expect(harness.billing.settleSpend(await ticket('b', 400n), 0n)).resolves.toBe(0n);
    expect(charged()).toBe(400n);
    expect(harness.db.charges.rows).toHaveLength(1);
  });

  it.each([['CANCELLING'], ['CANCELLED'], ['DELETING']])(
    'takes no new spend for a %s job',
    async (status) => {
      harness.db.setJob({ status });
      await expect(harness.billing.reserveSpend('job1', 1n)).rejects.toBeInstanceOf(
        HighlightLeaseLostError,
      );
    },
  );

  it('refuses a negative maximum or cost', async () => {
    await expect(harness.billing.reserveSpend('job1', -1n)).rejects.toThrow(RangeError);
    await expect(harness.billing.settleSpend(await ticket('a', 4n), -1n)).rejects.toThrow(
      RangeError,
    );
  });
});

describe('crash recovery', () => {
  // ADR-250: a pick is charged only after its record exists, so a call without one cost nothing.
  it('a new claim counts the dead holder’s unrecorded pick call as never charged', async () => {
    const dead = await ticket('a', 700n);
    harness.db.setJob({ generation: 2 });
    // The retried unit reserves again: the dead row is closed first, so everything is left.
    await expect(harness.billing.reserveModelSpend('job1', 'a', 400n)).resolves.toMatchObject({
      kind: HighlightSpendOutcomeKind.RESERVED,
    });
    expect(charged()).toBe(0n);
    // A late settle from the stale holder changes nothing.
    await expect(harness.billing.settleSpend(dead, 10n)).resolves.toBe(0n);
    expect(charged()).toBe(0n);
    expect(harness.db.charges.rows).toHaveLength(0);
  });

  it('a dead call that had stored its record counts the recorded figure', async () => {
    await ticket('a', 700n);
    harness.db.modelCalls.insert({ requestId: 'a', jobId: 'job1', chargedMicroUsd: 120n });
    harness.db.setJob({ generation: 2 });
    await ticket('b', 100n);
    expect(charged()).toBe(120n);
  });

  it('the sweep leaves a live holder alone and closes an abandoned one', async () => {
    await ticket('a', 700n);
    harness.db.modelCalls.insert({ requestId: 'a', jobId: 'job1', chargedMicroUsd: 700n });
    for (const row of harness.db.reservations.rows) row['createdAt'] = new Date(0);
    await expect(harness.recovery.recoverAbandoned(new Date(), 10)).resolves.toBe(0);
    harness.db.setJob({ leaseExpiresAt: null });
    await expect(harness.recovery.recoverAbandoned(new Date(), 10)).resolves.toBe(1);
    await expect(harness.recovery.recoverAbandoned(new Date(), 10)).resolves.toBe(0);
    expect(charged()).toBe(700n);
  });

  it('settling a ticket of a deleted job counts nothing', async () => {
    const gone = await ticket('a', 5n);
    harness.db.reservations.rows = [];
    await expect(harness.billing.settleSpend(gone, 5n)).resolves.toBe(0n);
  });
});
