import { randomUUID } from 'node:crypto';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CreditLedgerKind } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  later,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { CreditLateSettleState } from '../../enums/credit-late-settle-state.enum';
import { FREE_ALLOWANCE_LEDGER_REASON_USED_UNCOUNTED } from '../../constants/credit-free-allowance.constants';
import { type CreditLedgerDraft } from '../../types/credit.types';
import { CreditLateSettleRepository } from '../credit-late-settle.repository';
import { CreditLedgerRepository } from '../credit-ledger.repository';
import { CreditPackageRepository } from '../credit-package.repository';
import { CreditWalletRepository } from '../credit-wallet.repository';

describe.skipIf(!specDatabaseUrl)('credit repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let wallets: CreditWalletRepository;
  let ledger: CreditLedgerRepository;
  let late: CreditLateSettleRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    wallets = new CreditWalletRepository(prisma);
    ledger = new CreditLedgerRepository(prisma);
    late = new CreditLateSettleRepository(prisma);
  });

  afterAll(async () => close());

  const newWallet = async () => {
    const { id } = await seedUser(prisma);
    return wallets.ensure({ userId: id, periodKey: '2026-12', grantResetsAt: new Date() });
  };
  const draft = (
    wallet: { id: string; userId: string },
    over: Partial<CreditLedgerDraft> = {},
  ): CreditLedgerDraft => ({
    userId: wallet.userId,
    walletId: wallet.id,
    kind: CreditLedgerKind.PLAN_GRANT,
    amountMicroUsd: 0n,
    grantDeltaMicroUsd: 0n,
    purchasedDeltaMicroUsd: 0n,
    reservationId: null,
    requestId: null,
    provider: null,
    model: null,
    surface: null,
    workflow: null,
    sourceEventId: null,
    actorUserId: null,
    reason: null,
    ...over,
  });
  const fill = async (grant: bigint, purchased: bigint) => {
    const wallet = await newWallet();
    return requireRow(
      await wallets.applyMovements(wallet.id, [
        {
          walletUpdate: {
            grantMicroUsd: { increment: grant },
            purchasedMicroUsd: { increment: purchased },
          },
          ledger: draft(wallet, {
            amountMicroUsd: grant + purchased,
            grantDeltaMicroUsd: grant,
            purchasedDeltaMicroUsd: purchased,
          }),
        },
      ]),
      'UserCreditWallet',
    );
  };

  describe('CreditWalletRepository', () => {
    it('creates one wallet for two first calls', async () => {
      const { id: userId } = await seedUser(prisma);
      const params = { userId, periodKey: '2026-12', grantResetsAt: new Date() };

      const [a, b] = await Promise.all([wallets.ensure(params), wallets.ensure(params)]);
      expect(a.id).toBe(b.id);
      expect((await wallets.findByUserId(userId))?.id).toBe(a.id);
    });

    it('moves balances by deltas with a running balance, and rolls back on a failed step', async () => {
      const wallet = await fill(100n, 50n);
      expect(wallet).toMatchObject({ grantMicroUsd: 100n, purchasedMicroUsd: 50n });
      const step = {
        walletUpdate: {
          grantMicroUsd: { decrement: 10n },
          purchasedMicroUsd: { decrement: 5n },
          reservedMicroUsd: { increment: 3n },
          lifetimeGrantedMicroUsd: { increment: 1n },
          lifetimePurchasedMicroUsd: { increment: 2n },
          lifetimeConsumedMicroUsd: { increment: 15n },
          periodKey: '2027-01',
        },
        ledger: draft(wallet, { sourceEventId: randomUUID(), kind: CreditLedgerKind.CONSUMPTION }),
      };

      const moved = await wallets.applyMovements(wallet.id, [
        step,
        { walletUpdate: {}, ledger: draft(wallet) },
      ]);
      expect(moved).toMatchObject({
        grantMicroUsd: 90n,
        purchasedMicroUsd: 45n,
        reservedMicroUsd: 3n,
        lifetimeConsumedMicroUsd: 15n,
        periodKey: '2027-01',
      });
      const entry = await wallets.findLedgerEntryBySourceEventId(step.ledger.sourceEventId!);
      expect(entry?.balanceAfterMicroUsd).toBe(132n);
      // The same source event again: the unique key refuses and the balance stays.
      await expect(wallets.applyMovements(wallet.id, [step])).rejects.toThrow();
      expect((await wallets.findByUserId(wallet.userId))?.grantMicroUsd).toBe(90n);
      expect(await wallets.applyMovements(wallet.id, [step], async () => 0)).toBeNull();
    });

    it('locks a period roll only for the state the caller saw', async () => {
      const seen = await fill(5n, 0n);
      const lock = (wallet: typeof seen) =>
        prisma.transaction((tx) => wallets.lockForPeriodRoll(tx, wallet));

      expect(await lock(seen)).toBe(1);
      expect(await lock({ ...seen, grantMicroUsd: 4n })).toBe(0);
    });

    it('finds stale wallets, touches them and adds up the ledger', async () => {
      const { id: userId } = await seedUser(prisma);
      const old = await wallets.ensure({
        userId,
        periodKey: '0001-01',
        grantResetsAt: new Date(),
      });
      const stale = await wallets.findStalePeriodWallets('0001-02', 100, new Date(0));
      expect(stale.map((row) => row.id)).toContain(old.id);
      await wallets.touch(old.id);
      expect((await wallets.findByUserId(userId))?.updatedAt.getTime()).toBeGreaterThanOrEqual(
        old.updatedAt.getTime(),
      );

      const wallet = await fill(100n, 40n);
      expect(await wallets.sumGrantSpentSince(wallet.userId, new Date(0))).toBe(0n);
      await wallets.applyMovements(wallet.id, [
        {
          walletUpdate: { grantMicroUsd: { decrement: 30n } },
          ledger: draft(wallet, {
            kind: CreditLedgerKind.CONSUMPTION,
            amountMicroUsd: -30n,
            grantDeltaMicroUsd: -30n,
          }),
        },
      ]);
      expect(await wallets.sumGrantSpentSince(wallet.userId, new Date(0))).toBe(30n);
      expect(await wallets.sumLedgerDeltas(wallet.userId)).toEqual({
        grantMicroUsd: 70n,
        purchasedMicroUsd: 40n,
        amountMicroUsd: 110n,
      });
      expect(await wallets.sumLedgerDeltas('nobody')).toEqual({
        grantMicroUsd: 0n,
        purchasedMicroUsd: 0n,
        amountMicroUsd: 0n,
      });
    });
  });

  describe('CreditLedgerRepository', () => {
    it('pages, attributes, sums months and reads holds by id and prefix', async () => {
      const wallet = await newWallet();
      const at = new Date('2026-05-10T00:00:00.000Z');
      const reservationId = randomUUID();
      const prefix = `file_%:${randomUUID()}:`;
      const add = (over: Partial<CreditLedgerDraft>, occurredAt: Date) =>
        prisma.orm.public.CreditLedgerEntry.create({
          ...draft(wallet, over),
          balanceAfterMicroUsd: 0n,
          occurredAt,
        });
      const hold = await add(
        {
          kind: CreditLedgerKind.RESERVATION,
          reservationId,
          requestId: `${prefix}0`,
          surface: 'chat',
          workflow: 'w',
        },
        at,
      );
      const spend = await add(
        { kind: CreditLedgerKind.CONSUMPTION, reservationId, amountMicroUsd: -7n },
        later(at, 1000),
      );
      await add(
        { kind: CreditLedgerKind.CONSUMPTION, amountMicroUsd: -3n },
        new Date('2026-06-02T00:00:00.000Z'),
      );

      const userId = wallet.userId;
      const page = await ledger.findPage({ userId, limit: 1, cursor: null });
      expect(page).toHaveLength(2);
      const rest = await ledger.findPage({ userId, limit: 10, cursor: spend.id });
      expect(rest.map((row) => row.id)).toEqual([hold.id]);
      expect(await ledger.findPage({ userId, limit: 10, cursor: 'missing' })).toEqual([]);
      expect(await ledger.findReservationAttribution(reservationId)).toEqual({
        surface: 'chat',
        workflow: 'w',
      });
      expect(await ledger.aggregateMonthlyConsumption({ userId, from: at })).toEqual([
        { monthKey: '2026-06', consumedMicroUsd: 3n, entryCount: 1n },
        { monthKey: '2026-05', consumedMicroUsd: 7n, entryCount: 1n },
      ]);
      expect(await ledger.findHoldRequestIdsByPrefix(userId, prefix, at)).toEqual([`${prefix}0`]);
      expect(await ledger.findHoldRequestIdsByPrefix(userId, 'file%', at)).toEqual([]);
      expect(await ledger.findHoldsByRequestIds(userId, [`${prefix}0`], at)).toEqual([
        { requestId: `${prefix}0`, reservationId },
      ]);
      expect(await ledger.findSpendByReservationIds(userId, [reservationId], at)).toEqual([
        { reservationId, amountMicroUsd: -7n },
      ]);
      expect(await ledger.findRowsByReservationIds(userId, [reservationId], at)).toHaveLength(2);
      expect((await ledger.findByReservationId(reservationId)).map((row) => row.id)).toEqual([
        hold.id,
        spend.id,
      ]);
    });

    it('knows a waived free call by its ledger reason', async () => {
      const wallet = await newWallet();
      const reservationId = randomUUID();
      expect(await ledger.findFreeAllowanceCountsSlot(reservationId)).toBe(true);
      await prisma.orm.public.CreditLedgerEntry.create({
        ...draft(wallet, {
          kind: CreditLedgerKind.FREE_ALLOWANCE,
          reservationId,
          reason: FREE_ALLOWANCE_LEDGER_REASON_USED_UNCOUNTED,
        }),
        balanceAfterMicroUsd: 0n,
      });
      expect(await ledger.findFreeAllowanceCountsSlot(reservationId)).toBe(false);
    });
  });

  describe('CreditPackageRepository', () => {
    it('keeps one active version per package and lists only active ones', async () => {
      const repository = new CreditPackageRepository(prisma);
      const slug = `spec-${randomUUID()}`;
      const created = await repository.create({ slug, displayOrder: 1 });
      const publish = (version: number, previousVersionId: string | null) =>
        repository.publishVersion({
          packageId: created.id,
          priceMinor: 500 * version,
          currency: 'USD',
          creditMicroUsd: 5_000_000n,
          version,
          createdByUserId: null,
          previousVersionId,
        });

      expect(await repository.findLatestVersionNumber(created.id)).toBe(0);
      const first = await publish(1, null);
      const second = await publish(2, first.id);

      expect((await repository.findActiveVersion(created.id))?.id).toBe(second.id);
      expect(await repository.findLatestVersionNumber(created.id)).toBe(2);
      expect((await repository.findBySlug(slug))?.id).toBe(created.id);
      expect((await repository.findById(created.id))?.slug).toBe(slug);
      const active = (await repository.listActive()).find((row) => row.id === created.id);
      expect(active?.versions.map((row) => row.id)).toEqual([second.id]);
      const all = (await repository.listAll()).find((row) => row.id === created.id);
      expect(all?.versions.map((row) => row.version)).toEqual([2, 1]);
      expect(all?.versions[1]).toMatchObject({ isActive: false, activeKey: null });
    });
  });

  describe('CreditLateSettleRepository', () => {
    const open = async (userId: string, actualMicroUsd = 10n) =>
      late.openOrFind({ reservationId: randomUUID(), userId, actualMicroUsd });

    it('opens one row per reservation and tracks tries', async () => {
      const row = await open(randomUUID());
      const again = await late.openOrFind({
        reservationId: row.reservationId,
        userId: row.userId,
        actualMicroUsd: 99n,
      });

      expect(again).toMatchObject({ id: row.id, actualMicroUsd: 10n });
      await late.markTried(row.id, 'E1');
      expect(await late.findByReservationId(row.reservationId)).toMatchObject({
        attempts: 1,
        lastErrorCode: 'E1',
      });
      const later_ = new Date(Date.now() + 60_000);
      expect((await late.findUnfinished(later_, 10_000)).map((r) => r.id)).toContain(row.id);
      expect((await late.findByState(undefined, 10_000)).map((r) => r.id)).toContain(row.id);
      await late.markDone({
        id: row.id,
        state: CreditLateSettleState.BOOKED,
        chargedMicroUsd: 8n,
        shortfallMicroUsd: 2n,
      });
      expect(await late.findByReservationId(row.reservationId)).toMatchObject({
        state: 'BOOKED',
        chargedMicroUsd: 8n,
        attempts: 2,
        lastErrorCode: null,
      });
      expect(
        (await late.findByState(CreditLateSettleState.BOOKED, 10_000)).map((r) => r.id),
      ).toContain(row.id);
      expect((await late.findUnfinished(later_, 10_000)).map((r) => r.id)).not.toContain(row.id);
    });

    it('books a settle once and never below the balances', async () => {
      const wallet = await fill(100n, 50n);
      const booking = {
        reservationId: randomUUID(),
        userId: wallet.userId,
        walletId: wallet.id,
        grantMicroUsd: 60n,
        purchasedMicroUsd: 10n,
        provider: 'P',
        model: 'm',
        surface: null,
        workflow: null,
        sourceEventId: randomUUID(),
        reason: 'late',
      };

      expect(await late.book(booking)).toMatchObject({
        status: 'BOOKED',
        availableAfterMicroUsd: 80n,
      });
      expect(await late.book(booking)).toEqual({ status: 'DUPLICATE' });
      expect(await late.book({ ...booking, sourceEventId: randomUUID() })).toEqual({
        status: 'CONTENDED',
      });
      expect(await wallets.findByUserId(wallet.userId)).toMatchObject({
        grantMicroUsd: 40n,
        purchasedMicroUsd: 40n,
        lifetimeConsumedMicroUsd: 70n,
      });
    });

    it('lets only one of two racing bookings of the same settle move money', async () => {
      const wallet = await fill(100n, 0n);
      const booking = {
        reservationId: randomUUID(),
        userId: wallet.userId,
        walletId: wallet.id,
        grantMicroUsd: 30n,
        purchasedMicroUsd: 0n,
        provider: 'P',
        model: 'm',
        surface: null,
        workflow: null,
        sourceEventId: randomUUID(),
        reason: 'late',
      };

      const results = await Promise.all([late.book(booking), late.book(booking)]);
      expect(results.map((r) => r.status).sort()).toEqual(['BOOKED', 'DUPLICATE']);
      expect((await wallets.findByUserId(wallet.userId))?.grantMicroUsd).toBe(70n);
    });
  });
});
