import { randomUUID } from 'node:crypto';
import { DeepResearchExtendRefusal, DeepResearchJobSize } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  DeepResearchAdmissionBilling as Billing,
  DeepResearchExtensionState as Extension,
  DeepResearchAdmissionState as State,
} from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { DeepResearchWalletActivation } from '../../enums/deep-research-start-policy.enum';
import { DeepResearchSettleReason } from '../../enums/deep-research-price-policy.enum';
import { type DeepResearchAdmissionRow } from '../../types/deep-research-allowance.types';
import { type DeepResearchWalletStart } from '../../types/deep-research-wallet.types';
import { DeepResearchAdmissionRepository } from '../deep-research-admission.repository';
import { DeepResearchExtensionRepository } from '../deep-research-extension.repository';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const PERIOD = '2026-12';

describe.skipIf(!specDatabaseUrl)('deep research repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let admissions: DeepResearchAdmissionRepository;
  let extensions: DeepResearchExtensionRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    admissions = new DeepResearchAdmissionRepository(prisma);
    extensions = new DeepResearchExtensionRepository(prisma, admissions);
  });

  afterAll(async () => close());

  const newUser = async (): Promise<string> => (await seedUser(prisma)).id;
  const claimInput = (now = NOW, pricePolicyVersion: number | null = 1) => ({
    billing: Billing.PAID,
    periodKey: PERIOD,
    size: DeepResearchJobSize.STANDARD,
    priceMicroUsd: 1_000_000n,
    pricePolicyVersion,
    now,
  });
  const claim = async (userId: string, requestId = randomUUID()) => {
    await admissions.tryClaim({ userId, requestId, ...claimInput() });
    return requireRow(await admissions.find(userId, requestId), 'Admission');
  };
  const reread = async (row: DeepResearchAdmissionRow) =>
    requireRow(await admissions.find(row.userId, row.requestId), 'Admission');

  const start = (cap = 100_000_000n): DeepResearchWalletStart => ({
    terms: {
      priceFormula: 'v1',
      budgetMicroUsd: 2_000_000n,
      grossMarginBps: 1000,
      maxCostMicroUsd: 1_800_000n,
      acceptedCeilingMicroUsd: 2_000_000n,
      refundThresholdBps: 1,
      fullPriceBps: 2,
      successCoverageBps: 3,
      reportRetentionDays: 7,
    },
    lines: [
      { lineKey: 'b-read', priceMicroUsd: 500n, plannedUnits: 5 },
      { lineKey: 'a-search', priceMicroUsd: 700n, plannedUnits: 7 },
    ],
    dailyChargeCapMicroUsd: cap,
  });
  const activate = async (row: DeepResearchAdmissionRow, charged = 2_000_000n) => {
    await admissions.activateWallet(
      row,
      { creditRequestId: randomUUID(), chargedMicroUsd: charged, start: start() },
      NOW,
    );
    return reread(row);
  };

  const ask = (row: DeepResearchAdmissionRow, add: number, total: number) => ({
    admissionId: row.id,
    ask: {
      userId: row.userId,
      requestId: row.requestId,
      approvalKey: randomUUID(),
      pauseId: 'pause',
      addMicroUsd: add,
      expectedTotalMicroUsd: total,
    },
    mayStart: true,
    now: NOW,
    dailyChargeCapMicroUsd: 100_000_000n,
    maxExtensionsPerJob: 3,
    minTopUpMicroUsd: 1n,
    maxBudgetMicroUsd: 50_000_000n,
  });

  describe('DeepResearchAdmissionRepository', () => {
    it('claims once, quotes, then lets one take over move to a new attempt', async () => {
      const userId = await newUser();
      const row = await claim(userId);

      expect(await admissions.tryClaim({ userId, requestId: row.requestId, ...claimInput() })).toBe(
        false,
      );
      expect(await admissions.markQuoted(row, 5n)).toBe(true);
      expect(await admissions.markQuoted(row, 5n)).toBe(false);
      const quoted = await reread(row);
      expect(quoted).toMatchObject({ state: State.QUOTED, priceMicroUsd: 5n });

      expect(await admissions.takeOver(quoted, claimInput(NOW, 2))).toBe(true);
      expect(await admissions.takeOver(quoted, claimInput(NOW, 2))).toBe(false);
      const pending = await reread(row);
      expect(pending).toMatchObject({ state: State.PENDING, attempt: quoted.attempt });
      expect(await admissions.abandonStale(pending, NOW)).toBe(true);
      const released = await reread(row);
      expect(await admissions.takeOver(released, claimInput(NOW))).toBe(true);
      expect((await reread(row)).attempt).toBe(released.attempt + 1);
    });

    it('activates, settles once, records one refund and counts the month', async () => {
      const userId = await newUser();
      const row = await claim(userId);
      expect(
        await admissions.markActive(row, {
          billing: Billing.PAID,
          creditRequestId: 'c',
          chargedMicroUsd: 9n,
        }),
      ).toBe(true);

      expect(await admissions.countMonth(userId, PERIOD, Billing.PAID)).toBe(1);
      expect(await admissions.settle(row.id, State.RELEASED, NOW)).toBe(true);
      expect(await admissions.settle(row.id, State.CONSUMED, NOW)).toBe(false);
      await admissions.recordRefund(row.id, 9n);
      await admissions.recordRefund(row.id, 1n);
      expect((await reread(row)).refundedMicroUsd).toBe(9n);
      expect(await admissions.countMonth(userId, PERIOD, Billing.PAID)).toBe(0);
      const other = await claim(userId);
      await admissions.dropClaim(other);
      expect(await admissions.find(userId, other.requestId)).toBeNull();
    });

    it('tombstones an unknown key once', async () => {
      const userId = await newUser();
      const input = { userId, requestId: 'r', periodKey: PERIOD, now: NOW };

      expect(await admissions.tombstone(input)).toBe(true);
      expect(await admissions.tombstone(input)).toBe(false);
      expect(await admissions.find(userId, 'r')).toMatchObject({
        tombstone: true,
        state: State.RELEASED,
      });
    });

    it('stores a wallet start with its lines and refuses past the daily cap', async () => {
      const userId = await newUser();
      const row = await claim(userId);
      const input = { creditRequestId: 'c1', chargedMicroUsd: 2_000_000n };

      expect(
        await admissions.activateWallet(row, { ...input, start: start(1_000_000n) }, NOW),
      ).toBe(DeepResearchWalletActivation.OVER_DAILY_LIMIT);
      expect(await admissions.activateWallet(row, { ...input, start: start() }, NOW)).toBe(
        DeepResearchWalletActivation.ACTIVE,
      );
      expect(await admissions.activateWallet(row, { ...input, start: start() }, NOW)).toBe(
        DeepResearchWalletActivation.LOST,
      );
      const stored = await admissions.findPriceLines(await reread(row));
      expect(stored.lines.map((line) => [line.lineKey, line.priceMicroUsd])).toEqual([
        ['a-search', 700n],
        ['b-read', 500n],
      ]);
      expect(await admissions.walletChargedToday(userId, PERIOD, NOW)).toBe(2_000_000n);
      expect(await admissions.walletChargedToday(await newUser(), PERIOD, NOW)).toBe(0n);
    });

    it('settles a wallet job with every line in one transaction, or nothing', async () => {
      const row = await activate(await claim(await newUser()));
      const end = () => ({
        keepMicroUsd: 1_500_000n,
        settleReason: DeepResearchSettleReason.DELIVERED,
        cancelledAt: null,
        overrunCostMicroUsd: 0n,
        lines: [
          {
            lineKey: 'a-search',
            usedCostMicroUsd: 3n,
            ran: true,
            usedMicroUsd: 4n,
            doneUnits: 2,
            chargedMicroUsd: 4n,
          },
        ],
      });

      await expect(
        admissions.settleWallet(row, NOW, () => {
          throw new Error('facts do not add up');
        }),
      ).rejects.toThrow('facts');
      expect((await reread(row)).state).toBe(State.ACTIVE);
      expect(await admissions.settleWallet(row, NOW, end)).toBe(true);
      expect(await admissions.settleWallet(row, NOW, end)).toBe(false);
      expect((await reread(row)).keepMicroUsd).toBe(1_500_000n);
      const stored = await admissions.findPriceLines(row);
      expect(stored.lines[0]).toMatchObject({ doneUnits: 2, chargedMicroUsd: 4n });
    });

    it('keeps what a bought budget comes to, top-ups included', async () => {
      const row = await activate(await claim(await newUser()));
      const owned = await extensions.begin(ask(row, 1_000_000, 3_000_000));
      if (owned.kind !== 'owned') throw new Error(owned.kind);
      await extensions.decide(owned.extension, null, NOW);

      expect(await admissions.appliedTopUpCount(row)).toBe(1);
      expect((await admissions.findTopUps(row)).map((t) => t.addMicroUsd)).toEqual([1_000_000n]);
      expect(await admissions.walletChargedToday(row.userId, PERIOD, NOW)).toBe(3_000_000n);
      expect(await admissions.settleBudget(row, NOW, (topped) => topped + 5n)).toBe(true);
      expect(await admissions.settleBudget(row, NOW, () => 0n)).toBe(false);
      expect((await reread(row)).keepMicroUsd).toBe(1_000_005n);
    });
  });

  describe('DeepResearchExtensionRepository', () => {
    it('holds one pending top-up at a time and answers the same key the same way', async () => {
      const row = await activate(await claim(await newUser()));
      const first = ask(row, 1_000_000, 3_000_000);
      const owned = await extensions.begin(first);
      if (owned.kind !== 'owned') throw new Error(owned.kind);

      expect(await extensions.isPending(owned.extension.id)).toBe(true);
      expect((await extensions.begin(first)).kind).toBe('undecided');
      expect((await extensions.begin(ask(row, 1, 2_000_001))).kind).toBe('undecided');
      const conflict = await extensions.begin({ ...first, ask: { ...first.ask, pauseId: 'x' } });
      expect(conflict).toMatchObject({ refusal: DeepResearchExtendRefusal.CONFLICT });
      expect((await extensions.decide(owned.extension, null, NOW)).state).toBe(Extension.APPLIED);
      expect(
        (await extensions.decide(owned.extension, DeepResearchExtendRefusal.LIMIT, NOW)).state,
      ).toBe(Extension.APPLIED);
      expect((await extensions.begin(first)).kind).toBe('decided');
      expect(await extensions.isPending(owned.extension.id)).toBe(false);
    });

    it('refuses a job that is not running, and remembers a refusal', async () => {
      const row = await activate(await claim(await newUser()));
      const wrongTotal = await extensions.begin(ask(row, 1, 5));
      if (wrongTotal.kind !== 'decided') throw new Error(wrongTotal.kind);
      expect(wrongTotal.extension).toMatchObject({
        state: Extension.REFUSED,
        refusal: DeepResearchExtendRefusal.CONFLICT,
      });
      const owned = await extensions.begin(ask(row, 10, 2_000_010));
      if (owned.kind !== 'owned') throw new Error(owned.kind);
      expect(owned.extension.sequence).toBe(2);
      await admissions.settle(row.id, State.CONSUMED, NOW);

      expect((await extensions.decide(owned.extension, null, NOW)).refusal).toBe(
        DeepResearchExtendRefusal.NOT_ACTIVE,
      );
      expect((await extensions.begin(ask(row, 1, 2_000_001))).kind).toBe('refused');
      expect(await extensions.begin({ ...ask(row, 1, 1), admissionId: 'none' })).toMatchObject({
        kind: 'refused',
      });
    });

    it('lists refused top-ups of before a moment until they are checked', async () => {
      const row = await activate(await claim(await newUser()));
      const longAgo = new Date('2001-01-01T00:00:00.000Z');
      const refused = await extensions.begin({ ...ask(row, 1, 5), now: longAgo });
      if (refused.kind !== 'decided') throw new Error(refused.kind);
      const id = refused.extension.id;
      const mine = async () =>
        (await extensions.listUnchecked(new Date('2002-01-01T00:00:00.000Z'), 100)).filter(
          (topUp) => topUp.id === id,
        );

      expect((await mine())[0]?.admission.userId).toBe(row.userId);
      await extensions.markChecked(id, NOW);
      expect(await mine()).toEqual([]);
    });
  });
});
