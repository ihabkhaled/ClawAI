import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchCostStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { ClaimModelOutcome } from '../../../validation/enums/claim-model-outcome.enum';
import { ClaimModelLedgerRepository } from '../../../validation/repositories/claim-model-ledger.repository';
import { ResearchCostEntryRepository } from '../research-cost-entry.repository';

// One file for both users of the cost table: they read sums over every user, so each keeps to its own years.
describe.skipIf(!specDatabaseUrl)('the research cost ledger on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchCostEntryRepository;

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchCostEntryRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const run = (userId: string, startedAt: Date, over = {}) => ({
    ledgerKey: `spec:${randomUUID()}`,
    userId,
    runId: randomUUID(),
    threadId: null,
    jobRef: null,
    planSlug: 'pro',
    requestedDepth: 2,
    effectiveDepth: 2,
    deep: false,
    heldMicroUsd: 0,
    startedAt,
    ...over,
  });
  const spent = {
    searchCalls: 2,
    platformCalls: 1,
    pageFetches: 3,
    pageExtracts: 1,
    mediaSeconds: 5,
    costMicroUsd: 100,
  };
  const entryOf = (ledgerKey: string) =>
    database.prisma.orm.public.ResearchCostEntry.where({ ledgerKey }).first();

  describe('ResearchCostEntryRepository', () => {
    it('closes a run by adding its cost, ending its hold and giving back a deep run', async () => {
      const entry = run(randomUUID(), new Date('2901-01-01'), { deep: true, heldMicroUsd: 50 });
      await repo.createRun(entry);
      const close = {
        ...spent,
        ledgerKey: entry.ledgerKey,
        completedAt: new Date('2901-01-02'),
      };

      await repo.closeRun({ ...close, failed: false, releaseDeep: false });
      expect(await entryOf(entry.ledgerKey)).toMatchObject({
        status: ResearchCostStatus.COMPLETED,
        costMicroUsd: 100n,
        heldMicroUsd: 0n,
        searchCalls: 2,
        deep: true,
      });
      await repo.closeRun({ ...close, failed: true, releaseDeep: true });
      expect(await entryOf(entry.ledgerKey)).toMatchObject({
        status: ResearchCostStatus.FAILED,
        costMicroUsd: 200n,
        deep: false,
      });
      await expect(
        repo.closeRun({ ...close, ledgerKey: 'none', failed: false, releaseDeep: false }),
      ).rejects.toThrow('ResearchCostEntry');
    });

    it('adds up the calls of one day in one row', async () => {
      const entry = {
        ...spent,
        ledgerKey: `spec:${randomUUID()}`,
        userId: randomUUID(),
        startedAt: new Date('2902-01-01'),
      };

      await repo.addDirect(entry);
      await repo.addDirect(entry);

      expect(await entryOf(entry.ledgerKey)).toMatchObject({
        searchCalls: 4,
        platformCalls: 2,
        pageFetches: 6,
        pageExtracts: 2,
        mediaSeconds: 10,
        costMicroUsd: 200n,
      });
    });

    it('decides a run from the month of that user only', async () => {
      const userId = randomUUID();
      const window = {
        userId,
        monthStart: new Date('2903-02-01'),
        heldSince: new Date('2903-02-10'),
      };
      await repo.createRun(run(userId, new Date('2903-01-31'), { deep: true, heldMicroUsd: 1000 }));
      await repo.createRun(run(userId, new Date('2903-02-02'), { deep: true, heldMicroUsd: 500 }));
      await repo.createRun(run(userId, new Date('2903-02-11'), { heldMicroUsd: 40 }));
      await repo.addDirect({
        ...spent,
        ledgerKey: `spec:${randomUUID()}`,
        userId,
        startedAt: new Date('2903-02-03'),
      });
      const next = run(userId, new Date('2903-02-12'), { heldMicroUsd: 7 });

      const usage = await repo.openRunLocked(window, (seen) => ({ entry: next, result: seen }));

      expect(usage).toEqual({ deepRuns: 1, spentMicroUsd: 100, heldMicroUsd: 40 });
      expect((await entryOf(next.ledgerKey))?.heldMicroUsd).toBe(7n);
    });

    it('reports totals, the top users, threads and jobs, and their run counts', async () => {
      const since = new Date('2990-01-01');
      expect((await repo.totalsSince(since)).sums.costMicroUsd).toBeNull();
      const [big, small, thread, job] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      const seed = async (userId: string, cost: number, over: object) => {
        const entry = run(userId, new Date('2991-01-01'), over);
        await repo.createRun(entry);
        await repo.closeRun({
          ...spent,
          costMicroUsd: cost,
          ledgerKey: entry.ledgerKey,
          failed: false,
          releaseDeep: false,
          completedAt: new Date('2991-01-02'),
        });
      };
      await seed(big, 900, { threadId: thread, deep: true });
      await seed(big, 100, { threadId: thread });
      await seed(small, 10, { jobRef: job });

      expect(await repo.totalsSince(since)).toMatchObject({
        sums: { searchCalls: 6, pageFetches: 9, costMicroUsd: 1010n },
        lastAt: new Date('2991-01-01'),
      });
      expect((await repo.topUsers(since, 5)).map((row) => row.ref)).toEqual([big, small]);
      expect(await repo.topThreads(since, 5)).toMatchObject([
        { ref: thread, userId: big, sums: { costMicroUsd: 1000n } },
      ]);
      expect(await repo.topJobs(since, 5)).toMatchObject([{ ref: job, userId: small }]);
      expect(await repo.countRunsSince(since, false)).toBe(3);
      expect(await repo.countRunsSince(since, true)).toBe(1);
      expect(await repo.runCountsByUser(since, [big], false)).toEqual([{ ref: big, count: 2 }]);
      expect(await repo.runCountsByThread(since, [thread], true)).toEqual([
        { ref: thread, count: 1 },
      ]);
      expect(await repo.runCountsByJob(since, [job], false)).toEqual([{ ref: job, count: 1 }]);
    });

    it('deletes only the rows started before the cutoff', async () => {
      const userId = randomUUID();
      const old = run(userId, new Date('1970-01-02'));
      const kept = run(userId, new Date('2905-01-01'));
      await repo.createRun(old);
      await repo.createRun(kept);

      expect(await repo.deleteStartedBefore(new Date('1975-01-01'))).toBe(1);
      expect(await entryOf(old.ledgerKey)).toBeNull();
      expect(await entryOf(kept.ledgerKey)).not.toBeNull();
    });
  });

  describe('ClaimModelLedgerRepository', () => {
    const now = new Date('2100-03-15T12:00:00.000Z');
    const hold = (ledgerKey: string, userId: string, over = {}) => ({
      userId,
      ledgerKey,
      worstCaseMicroUsd: 100,
      dailyCapMicroUsd: 1_000_000,
      planBudgets: new Map<string, number | null>([['pro', 1000]]),
      now,
      ...over,
    });

    it('holds within the limits, then books the real cost and ends the hold', async () => {
      const ledger = new ClaimModelLedgerRepository(database.prisma);
      const entry = run(randomUUID(), now);
      await repo.createRun(entry);

      expect(await ledger.hold(hold(entry.ledgerKey, entry.userId))).toBeNull();
      expect((await entryOf(entry.ledgerKey))?.modelHeldMicroUsd).toBe(100n);
      await ledger.settle(entry.ledgerKey, 100, {
        calls: 2,
        inputTokens: 10,
        outputTokens: 4,
        costMicroUsd: 30,
      });

      expect(await entryOf(entry.ledgerKey)).toMatchObject({
        modelCalls: 2,
        modelInputTokens: 10,
        modelOutputTokens: 4,
        modelCostMicroUsd: 30n,
        costMicroUsd: 30n,
        modelHeldMicroUsd: 0n,
      });
      await expect(
        ledger.settle('none', 0, {
          calls: 0,
          inputTokens: 0,
          outputTokens: 0,
          costMicroUsd: 0,
        }),
      ).rejects.toThrow('ResearchCostEntry');
    });

    it('refuses without a ledger row, over the daily cap, or over the plan budget', async () => {
      const ledger = new ClaimModelLedgerRepository(database.prisma);
      const entry = run(randomUUID(), now, { heldMicroUsd: 950 });
      await repo.createRun(entry);

      expect(await ledger.hold(hold('none', entry.userId))).toBe(ClaimModelOutcome.NO_LEDGER);
      expect(await ledger.hold(hold(entry.ledgerKey, entry.userId, { dailyCapMicroUsd: 99 }))).toBe(
        ClaimModelOutcome.DAILY_LIMIT,
      );
      expect(await ledger.hold(hold(entry.ledgerKey, entry.userId))).toBe(
        ClaimModelOutcome.USER_BUDGET,
      );
      expect((await entryOf(entry.ledgerKey))?.modelHeldMicroUsd).toBe(0n);
      expect(
        await ledger.hold(hold(entry.ledgerKey, entry.userId, { planBudgets: new Map() })),
      ).toBeNull();
    });
  });
});
