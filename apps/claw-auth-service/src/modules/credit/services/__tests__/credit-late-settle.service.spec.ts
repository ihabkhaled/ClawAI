import { type Mock, vi } from 'vitest';

import { CreditLedgerKind, WeightedUsageState } from '../../../../generated/prisma';
import { type WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { CreditLateSettleState } from '../../enums/credit-late-settle-state.enum';
import { type CreditLateSettleRepository } from '../../repositories/credit-late-settle.repository';
import { type CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import { type CreditLateSettleRow } from '../../types/credit-late-settle.types';
import { CreditLateSettleService } from '../credit-late-settle.service';
import { type CreditWalletService } from '../credit-wallet.service';

const RECORD = {
  reservationId: 'res-1',
  userId: 'user-1',
  provider: 'XAI',
  model: 'grok-imagine-video',
  workflow: 'video',
  isPayg: true,
  isFreeAllowance: false,
  state: WeightedUsageState.RELEASED,
  creditGrantMicroUsd: 300_000n,
  creditPurchasedMicroUsd: 200_000n,
};

const SWEEP_ROWS = [{ kind: CreditLedgerKind.RESERVATION_RELEASE, reason: 'TIMEOUT' }];

function item(overrides: Partial<CreditLateSettleRow> = {}): CreditLateSettleRow {
  return {
    id: 'item-1',
    reservationId: 'res-1',
    userId: 'user-1',
    state: CreditLateSettleState.PENDING,
    actualMicroUsd: 400_000n,
    chargedMicroUsd: 0n,
    shortfallMicroUsd: 0n,
    attempts: 0,
    lastErrorCode: null,
    createdAt: new Date('2026-12-24T10:00:00.000Z'),
    updatedAt: new Date('2026-12-24T10:00:00.000Z'),
    bookedAt: null,
    ...overrides,
  };
}

function wallet(grant: bigint, purchased: bigint) {
  return {
    id: 'wallet-1',
    grantMicroUsd: grant,
    purchasedMicroUsd: purchased,
    reservedMicroUsd: 0n,
    periodGrantMicroUsd: 1_000_000n,
  };
}

describe('CreditLateSettleService', () => {
  let outbox: {
    openOrFind: Mock;
    book: Mock;
    markDone: Mock;
    markTried: Mock;
    findByState: Mock;
    findUnfinished: Mock;
  };
  let usage: { findByReservationId: Mock; recordLateSettleCost: Mock };
  let ledger: { findByReservationId: Mock };
  let wallets: { ensure: Mock };
  let service: CreditLateSettleService;

  const input = (actualMicroUsd: bigint) => ({
    record: RECORD as never,
    actualMicroUsd,
    surface: 'VIDEO',
    workflow: 'video',
  });

  beforeEach(() => {
    outbox = {
      openOrFind: vi.fn().mockResolvedValue(item()),
      book: vi.fn().mockResolvedValue({
        status: 'BOOKED',
        availableAfterMicroUsd: 600_000n,
        periodGrantMicroUsd: 1_000_000n,
      }),
      markDone: vi.fn().mockResolvedValue(undefined),
      markTried: vi.fn().mockResolvedValue(undefined),
      findByState: vi.fn().mockResolvedValue([]),
      findUnfinished: vi.fn().mockResolvedValue([]),
    };
    usage = {
      findByReservationId: vi.fn().mockResolvedValue(RECORD),
      recordLateSettleCost: vi.fn().mockResolvedValue(1),
    };
    ledger = { findByReservationId: vi.fn().mockResolvedValue(SWEEP_ROWS) };
    wallets = { ensure: vi.fn().mockResolvedValue(wallet(1_000_000n, 500_000n)) };
    service = new CreditLateSettleService(
      outbox as unknown as CreditLateSettleRepository,
      usage as unknown as WeightedUsageRepository,
      ledger as unknown as CreditLedgerRepository,
      wallets as unknown as CreditWalletService,
    );
  });

  it('books the measured cost of a swept hold, grant first', async () => {
    const settlement = await service.book(input(400_000n));

    expect(outbox.book).toHaveBeenCalledWith(
      expect.objectContaining({
        grantMicroUsd: 400_000n,
        purchasedMicroUsd: 0n,
        sourceEventId: 'late-settle:res-1',
      }),
    );
    expect(outbox.markDone).toHaveBeenCalledWith({
      id: 'item-1',
      state: CreditLateSettleState.BOOKED,
      chargedMicroUsd: 400_000n,
      shortfallMicroUsd: 0n,
    });
    expect(settlement?.chargedMicroUsd).toBe(400_000n);
  });

  it('keeps the vendor cost and the margin on the usage row before the money moves', async () => {
    await service.book({ ...input(400_000n), vendorMicroUsd: 333_334n, marginBps: 2000 });

    expect(usage.recordLateSettleCost).toHaveBeenCalledWith({
      reservationId: 'res-1',
      actualCostMicroUsd: 333_334n,
      mediaMarginBps: 2000,
      chargedMicroUsd: 400_000n,
    });
    expect(usage.recordLateSettleCost.mock.invocationCallOrder[0]).toBeLessThan(
      outbox.book.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
    );
  });

  it('writes no cost columns when no vendor cost was given (a retry from the outbox)', async () => {
    await service.book(input(400_000n));

    expect(usage.recordLateSettleCost).not.toHaveBeenCalled();
  });

  it('books nothing for a negative amount instead of paying the user', async () => {
    await service.book(input(-5n));

    expect(outbox.book).not.toHaveBeenCalled();
    expect(outbox.markDone).toHaveBeenCalledWith(
      expect.objectContaining({ state: CreditLateSettleState.BOOKED, chargedMicroUsd: 0n }),
    );
  });

  it('settles a hold once even when two settles arrive together', async () => {
    outbox.openOrFind
      .mockResolvedValueOnce(item())
      .mockResolvedValueOnce(item({ state: CreditLateSettleState.BOOKED }));

    const [first, second] = await Promise.all([
      service.book(input(400_000n)),
      service.book(input(400_000n)),
    ]);

    expect([first, second].filter((settlement) => settlement !== null)).toHaveLength(1);
    expect(outbox.book).toHaveBeenCalledTimes(1);
  });

  it('never charges more than the hold was', async () => {
    await service.book(input(9_000_000n));

    expect(outbox.book).toHaveBeenCalledWith(
      expect.objectContaining({ grantMicroUsd: 500_000n, purchasedMicroUsd: 0n }),
    );
  });

  it('books what the wallet holds and keeps the rest as SHORT for the admin', async () => {
    wallets.ensure.mockResolvedValue(wallet(100_000n, 50_000n));

    await service.book(input(400_000n));

    expect(outbox.book).toHaveBeenCalledWith(
      expect.objectContaining({ grantMicroUsd: 100_000n, purchasedMicroUsd: 50_000n }),
    );
    expect(outbox.markDone).toHaveBeenCalledWith({
      id: 'item-1',
      state: CreditLateSettleState.SHORT,
      chargedMicroUsd: 150_000n,
      shortfallMicroUsd: 250_000n,
    });
  });

  it('writes no ledger row for an empty wallet and still keeps the item', async () => {
    wallets.ensure.mockResolvedValue(wallet(0n, 0n));

    await service.book(input(400_000n));

    expect(outbox.book).not.toHaveBeenCalled();
    expect(outbox.markDone).toHaveBeenCalledWith(
      expect.objectContaining({
        state: CreditLateSettleState.SHORT,
        chargedMicroUsd: 0n,
        shortfallMicroUsd: 400_000n,
      }),
    );
  });

  it('books nothing for a hold that was given back for another reason', async () => {
    ledger.findByReservationId.mockResolvedValue([
      { kind: CreditLedgerKind.RESERVATION_RELEASE, reason: 'PROVIDER_ERROR' },
    ]);

    await expect(service.book(input(400_000n))).resolves.toBeNull();
    expect(outbox.openOrFind).not.toHaveBeenCalled();
  });

  it.each([
    ['a hold still open', { state: WeightedUsageState.RESERVED }],
    ['a hold already settled', { state: WeightedUsageState.FINALIZED }],
    ['a free-allowance call', { isFreeAllowance: true }],
    ['a call that is not PAYG', { isPayg: false }],
  ])('books nothing for %s', async (_name, change) => {
    usage.findByReservationId.mockResolvedValue({ ...RECORD, ...change });

    await expect(service.book(input(400_000n))).resolves.toBeNull();
    expect(outbox.book).not.toHaveBeenCalled();
  });

  it('books nothing for an unknown reservation', async () => {
    usage.findByReservationId.mockResolvedValue(null);

    await expect(service.book(input(400_000n))).resolves.toBeNull();
  });

  it('answers a second settle of the same hold without moving money', async () => {
    outbox.openOrFind.mockResolvedValue(item({ state: CreditLateSettleState.BOOKED }));

    await expect(service.book(input(400_000n))).resolves.toBeNull();
    expect(outbox.book).not.toHaveBeenCalled();
  });

  it('answers null when the ledger already holds this settle', async () => {
    outbox.book.mockResolvedValue({ status: 'DUPLICATE' });

    await expect(service.book(input(400_000n))).resolves.toBeNull();
    expect(outbox.markDone).not.toHaveBeenCalled();
  });

  it('reads the wallet again when another request moved it, then gives up as PENDING', async () => {
    outbox.book.mockResolvedValue({ status: 'CONTENDED' });

    await expect(service.book(input(400_000n))).resolves.toBeNull();
    expect(outbox.book).toHaveBeenCalledTimes(3);
    expect(wallets.ensure).toHaveBeenCalledTimes(3);
    expect(outbox.markTried).toHaveBeenCalledWith('item-1', 'WALLET_CONTENDED');
    expect(outbox.markDone).not.toHaveBeenCalled();
  });

  it('finishes an item a crash left PENDING, from the amount it kept', async () => {
    outbox.findUnfinished.mockResolvedValue([item({ actualMicroUsd: 250_000n })]);

    const booked = await service.retryUnfinished(new Date('2026-12-24T11:00:00.000Z'));

    expect(booked).toBe(1);
    expect(outbox.book).toHaveBeenCalledWith(expect.objectContaining({ grantMicroUsd: 250_000n }));
  });

  it('lists items as text so no money figure loses digits', async () => {
    outbox.findByState.mockResolvedValue([
      item({ state: CreditLateSettleState.SHORT, shortfallMicroUsd: 9_007_199_254_740_993n }),
    ]);

    const [view] = await service.list(CreditLateSettleState.SHORT);

    expect(view?.shortfallMicroUsd).toBe('9007199254740993');
    expect(outbox.findByState).toHaveBeenCalledWith(CreditLateSettleState.SHORT, 100);
  });

  it('books a hold that was undone as overdrawn but still used by a retry', async () => {
    ledger.findByReservationId.mockResolvedValue([
      { kind: CreditLedgerKind.RESERVATION_RELEASE, reason: 'OVERDRAWN' },
    ]);
    await expect(service.book(input(400_000n))).resolves.not.toBeNull();
    expect(outbox.book).toHaveBeenCalledTimes(1);
  });
});
