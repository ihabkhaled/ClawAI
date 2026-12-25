import { describe, expect, it, vi } from 'vitest';
import { fileTryChargeId, fileTryChargePrefix } from '@claw/shared-types';

import { FeatureUsageState } from '../../../../generated/prisma';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileTryRefundService } from '../file-try-refund.service';

const TURN = { userMessageId: 'msg-1', regenerateCounter: 0 };
const CHARGE = (tag: string) => fileTryChargeId(TURN, tag);

type Hold = {
  id: string;
  requestId: string;
  state: FeatureUsageState;
  releaseCode: string | null;
  tryRefundState: string | null;
  reservedAt: Date;
};
type Charge = {
  id: string;
  userId: string;
  chargeId: string;
  totalTokens: number;
  refundedAt: Date | null;
};

function setup({
  holds,
  charges,
  creditIds = [],
  creditPending = false,
  refundedTurns = 0,
}: {
  holds: Hold[];
  charges: Charge[];
  creditIds?: string[];
  creditPending?: boolean;
  refundedTurns?: number;
}) {
  const usage = {
    findTurnHolds: vi.fn(async () => holds),
    setTryRefundState: vi.fn(async (ids: string[], state: string) => {
      for (const hold of holds) if (ids.includes(hold.id)) hold.tryRefundState = state;
    }),
    claimTryRefundPlace: vi.fn(async ({ ids, limit }: { ids: string[]; limit: number }) => {
      if (holds.some((hold) => ids.includes(hold.id) && hold.tryRefundState === 'DONE'))
        return 'known';
      return refundedTurns >= limit ? 'over' : 'claimed';
    }),
  };
  const windowMoves: string[] = [];
  const markers = new Set<string>();
  const quota = {
    giveBackToWindows: vi.fn(async (charge: Charge) => {
      if (markers.has(charge.id)) return false;
      markers.add(charge.id);
      windowMoves.push(charge.chargeId);
      return true;
    }),
  };
  const chargeRepo = {
    findByPrefix: vi.fn(async (userId: string, prefix: string) =>
      charges.filter((c) => c.userId === userId && c.chargeId.startsWith(prefix)),
    ),
    refund: vi.fn(async (charge: Charge, at: Date) => {
      const row = charges.find((c) => c.id === charge.id);
      if (row?.refundedAt !== null) return { refunded: false };
      row.refundedAt = at;
      return { refunded: true };
    }),
  };
  const creditRefund = {
    refund: vi.fn(async (input: { requestIds: string[] }) =>
      creditPending
        ? { pending: true, refundedMicroUsd: 0 }
        : { pending: false, refundedMicroUsd: input.requestIds.length > 0 ? 500 : 0 },
    ),
  };
  const ledger = { findHoldRequestIdsByPrefix: vi.fn(async () => creditIds) };
  const service = new FileTryRefundService(
    usage as never,
    chargeRepo as never,
    quota as never,
    creditRefund as never,
    ledger as never,
    createDefaultSettingsReader(),
  );
  return { service, usage, chargeRepo, creditRefund, windowMoves, holds, charges };
}

const failedHold = (code: string, extra: Partial<Hold> = {}): Hold => ({
  id: 'h1',
  requestId: 'file:msg-1:0:0',
  state: FeatureUsageState.RELEASED,
  releaseCode: code,
  tryRefundState: 'PENDING',
  reservedAt: new Date('2026-12-23T10:00:00Z'),
  ...extra,
});
const charge = (tag: string, tokens: number, extra: Partial<Charge> = {}): Charge => ({
  id: `c-${tag}`,
  userId: 'u1',
  chargeId: CHARGE(tag),
  totalTokens: tokens,
  refundedAt: null,
  ...extra,
});

describe('FileTryRefundService', () => {
  it('gives back exactly the charges named by the try, and says how many tokens', async () => {
    const t = setup({
      holds: [failedHold('SCAN_REFUSED')],
      charges: [
        charge('a', 700),
        charge('b', 369),
        { ...charge('x', 5000), chargeId: 'filetry:msg-2:0:x', id: 'c-other-turn' },
        { ...charge('y', 9000), userId: 'u2', id: 'c-other-user' },
      ],
    });

    const answer = await t.service.refundTurn('u1', TURN);

    expect(answer).toEqual({ state: 'REFUNDED', tokens: 1069, creditMicroUsd: 500 });
    expect(t.windowMoves).toEqual([CHARGE('a'), CHARGE('b')]);
    expect(t.charges.find((c) => c.id === 'c-other-turn')?.refundedAt).toBeNull();
    expect(t.charges.find((c) => c.id === 'c-other-user')?.refundedAt).toBeNull();
    expect(t.holds[0]?.tryRefundState).toBe('DONE');
    expect(t.creditRefund.refund).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        reason: 'NO_FILE',
        requestIds: [CHARGE('a'), CHARGE('b')],
      }),
    );
  });

  it('moves money once when the same refund is asked twice', async () => {
    const t = setup({
      holds: [failedHold('SCAN_REFUSED')],
      charges: [charge('a', 700), charge('b', 369)],
    });

    const first = await t.service.refundTurn('u1', TURN);
    const second = await t.service.refundTurn('u1', TURN);

    expect(second).toEqual(first);
    expect(t.windowMoves).toHaveLength(2);
    expect(t.chargeRepo.refund.mock.results.length).toBe(2);
  });

  it('moves money once when two replicas ask at the same time', async () => {
    const t = setup({ holds: [failedHold('SCAN_REFUSED')], charges: [charge('a', 700)] });

    const answers = await Promise.all([
      t.service.refundTurn('u1', TURN),
      t.service.refundTurn('u1', TURN),
    ]);

    expect(t.windowMoves).toEqual([CHARGE('a')]);
    expect(answers[0]).toEqual(answers[1]);
  });

  it('refunds the credit holds that carry the try prefix even when no plan-token charge was written', async () => {
    const t = setup({
      holds: [failedHold('BUSY')],
      charges: [],
      creditIds: [CHARGE('paid')],
    });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({
      state: 'REFUNDED',
      tokens: 0,
      creditMicroUsd: 500,
    });
    expect(t.creditRefund.refund).toHaveBeenCalledWith(
      expect.objectContaining({ requestIds: [CHARGE('paid')] }),
    );
  });

  it('says PENDING, and promises nothing, while a credit hold is still open', async () => {
    const t = setup({
      holds: [failedHold('BUSY')],
      charges: [charge('a', 700)],
      creditPending: true,
    });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'PENDING' });
    expect(t.holds[0]?.tryRefundState).toBe('PENDING');
  });

  it('owes nothing, and stops the background job, when the user pressed Stop', async () => {
    const t = setup({ holds: [failedHold('CANCELLED')], charges: [charge('a', 700)] });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'NOT_OWED' });
    expect(t.windowMoves).toEqual([]);
    expect(t.holds[0]?.tryRefundState).toBe('NOT_OWED');
  });

  it('owes nothing when a file was delivered', async () => {
    const t = setup({
      holds: [
        failedHold('SCAN_REFUSED'),
        failedHold('', { id: 'h2', state: FeatureUsageState.CONSUMED, releaseCode: null }),
      ],
      charges: [charge('a', 700)],
    });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'NOT_OWED' });
    expect(t.windowMoves).toEqual([]);
  });

  it('waits while a slot of the turn is still held', async () => {
    const t = setup({
      holds: [failedHold('', { state: FeatureUsageState.RESERVED, releaseCode: null })],
      charges: [charge('a', 700)],
    });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'PENDING' });
    expect(t.windowMoves).toEqual([]);
  });

  it('withholds the refund past the hourly limit, and leaves the tokens charged', async () => {
    const t = setup({
      holds: [failedHold('SCAN_REFUSED')],
      charges: [charge('a', 700)],
      refundedTurns: 10,
    });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'CAPPED' });
    expect(t.windowMoves).toEqual([]);
    expect(t.holds[0]?.tryRefundState).toBe('CAPPED');
  });

  it('does not count a turn that was already refunded against the hourly limit', async () => {
    const t = setup({
      holds: [failedHold('SCAN_REFUSED', { tryRefundState: 'DONE' })],
      charges: [charge('a', 700, { refundedAt: new Date() })],
      refundedTurns: 10,
    });

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({
      state: 'REFUNDED',
      tokens: 700,
      creditMicroUsd: 500,
    });
  });

  it('gives nothing back, and leaves the turn waiting, while the limit cannot be read', async () => {
    const t = setup({ holds: [failedHold('SCAN_REFUSED')], charges: [charge('a', 700)] });
    t.usage.claimTryRefundPlace.mockRejectedValueOnce(new Error('db down'));

    await expect(t.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'PENDING' });

    expect(t.windowMoves).toEqual([]);
    expect(t.creditRefund.refund).not.toHaveBeenCalled();
    expect(t.holds[0]?.tryRefundState).toBe('PENDING');
    await expect(t.service.refundTurn('u1', TURN)).resolves.toMatchObject({ state: 'REFUNDED' });
  });

  it('leaves a turn with nothing charged open for the early caller and closes it for the background job', async () => {
    const early = setup({ holds: [failedHold('SCAN_REFUSED')], charges: [] });
    await expect(early.service.refundTurn('u1', TURN)).resolves.toEqual({ state: 'NOT_OWED' });
    expect(early.holds[0]?.tryRefundState).toBe('PENDING');

    const late = setup({ holds: [failedHold('SCAN_REFUSED')], charges: [] });
    await expect(late.service.refundTurn('u1', TURN, { settled: true })).resolves.toEqual({
      state: 'NOT_OWED',
    });
    expect(late.holds[0]?.tryRefundState).toBe('NOT_OWED');
  });

  it('never looks past the prefix of its own turn', async () => {
    const t = setup({ holds: [failedHold('SCAN_REFUSED')], charges: [charge('a', 1)] });
    await t.service.refundTurn('u1', TURN);
    expect(t.chargeRepo.findByPrefix).toHaveBeenCalledWith('u1', fileTryChargePrefix(TURN));
  });
});
