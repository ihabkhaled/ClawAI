import { randomUUID } from 'node:crypto';
import { DeepResearchPriceLineKey } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchChargeStatus, ResearchJobStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { runLedgerKey } from '../../../governance/utilities/spend-cost.utility';
import { DeepJobHoldResult } from '../../enums/deep-job-hold-result.enum';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import { ResearchJobChargeRepository } from '../research-job-charge.repository';
import { ResearchJobReportChargeRepository } from '../research-job-report-charge.repository';

describe.skipIf(!specDatabaseUrl)('the money ledger of a job on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let charges: ResearchJobChargeRepository;
  let reportCharges: ResearchJobReportChargeRepository;

  beforeAll(() => {
    database = connectSpecDatabase();
    charges = new ResearchJobChargeRepository(database.prisma);
    reportCharges = new ResearchJobReportChargeRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const running = (over = {}) =>
    seedJob(database.prisma, {
      status: ResearchJobStatus.RUNNING,
      leaseToken: 'lease',
      maxCostMicroUsd: 1000n,
      // A past end keeps these overspent calls out of the gauges spec, which counts from a later time.
      finishedAt: new Date('2000-01-01'),
      ...over,
    });
  const jobOf = async (id: string) => database.prisma.orm.public.ResearchJob.where({ id }).first();
  const chargeOf = (jobId: string, operationId: string) =>
    database.prisma.orm.public.ResearchJobCharge.where({ jobId, operationId }).first();
  const hold = (jobId: string, operationId: string, maxMicroUsd: number, over = {}) =>
    charges.hold({
      jobId,
      operationId,
      maxMicroUsd,
      leaseToken: 'lease',
      lineKey: DeepResearchPriceLineKey.BASE,
      ...over,
    });
  const options = [{ key: DeepResearchPriceLineKey.SECOND_REVIEW, maxCostMicroUsd: 300 }];

  describe('ResearchJobChargeRepository', () => {
    it('holds within the cap once per operation, and not for a lost lease', async () => {
      const job = await running();

      expect(await hold(job.id, 'a', 600)).toBe(DeepJobHoldResult.HELD);
      expect(await hold(job.id, 'a', 100)).toBe(DeepJobHoldResult.REPEAT);
      expect(await hold(job.id, 'b', 500)).toBe(DeepJobHoldResult.NO_ROOM);
      expect(await hold(job.id, 'c', 1, { leaseToken: 'other' })).toBe(DeepJobHoldResult.NO_ROOM);
      expect(await hold(job.id, 'd', 1, { lineKey: DeepResearchPriceLineKey.SECOND_REVIEW })).toBe(
        DeepJobHoldResult.NO_ROOM,
      );
      expect((await jobOf(job.id))?.heldMicroUsd).toBe(600n);
    });

    it('books a cost once, at most the hold, and adds it to a finished month row', async () => {
      const job = await running();
      await database.prisma.orm.public.ResearchCostEntry.create({
        ledgerKey: runLedgerKey(job.runId),
        origin: 'RUN',
        userId: job.userId,
        costMicroUsd: 5n,
        completedAt: new Date(),
      });
      await hold(job.id, 'a', 100);

      expect(await charges.settle(job.id, 'a', 250)).toBe(true);
      expect(await charges.settle(job.id, 'a', 250)).toBe(false);

      expect(await jobOf(job.id)).toMatchObject({ heldMicroUsd: 0n, costMicroUsd: 100n });
      expect(await chargeOf(job.id, 'a')).toMatchObject({
        status: ResearchChargeStatus.SETTLED,
        costMicroUsd: 250n,
      });
      expect((await chargeOf(job.id, 'a'))?.settledAt).toBeInstanceOf(Date);
      const row = await database.prisma.orm.public.ResearchCostEntry.where({
        ledgerKey: runLedgerKey(job.runId),
      }).first();
      expect(row?.costMicroUsd).toBe(105n);
    });

    it('frees a released call, keeps an unknown one held and closes what is left', async () => {
      const job = await running();
      await hold(job.id, 'a', 100);
      await hold(job.id, 'b', 200);
      await hold(job.id, 'c', 300);

      expect(await charges.release(job.id, 'a')).toBe(true);
      expect(await charges.release(job.id, 'a')).toBe(false);
      expect((await jobOf(job.id))?.heldMicroUsd).toBe(500n);
      expect(await hold(job.id, 'a', 100)).toBe(DeepJobHoldResult.HELD);
      expect(await charges.unknown(job.id, 'b', 150)).toBe(true);
      expect(await charges.unknown(job.id, 'b', null)).toBe(false);
      expect(await charges.release(job.id, 'b')).toBe(false);
      expect(await charges.closeOpen(job.id)).toBe(2);
      expect((await chargeOf(job.id, 'c'))?.status).toBe(ResearchChargeStatus.UNKNOWN);
      expect((await jobOf(job.id))?.heldMicroUsd).toBe(600n);
    });

    it('leaves a late cost of an ended job on its own row only', async () => {
      const job = await running();
      await hold(job.id, 'a', 100);
      await charges.unknown(job.id, 'a', null);
      await database.prisma.orm.public.ResearchJob.where({ id: job.id }).updateAndCount({
        status: ResearchJobStatus.COMPLETED,
      });

      expect(await charges.settle(job.id, 'a', 80)).toBe(true);

      expect((await jobOf(job.id))?.costMicroUsd).toBe(0n);
      expect(await chargeOf(job.id, 'a')).toMatchObject({ costMicroUsd: 80n, settledAt: null });
    });

    it('keeps each option inside its own cap and the job outside of it', async () => {
      const job = await running({ optionCaps: options });
      const line = { lineKey: DeepResearchPriceLineKey.SECOND_REVIEW };

      expect(await hold(job.id, 'base', 800)).toBe(DeepJobHoldResult.NO_ROOM);
      expect(await hold(job.id, 'base', 700)).toBe(DeepJobHoldResult.HELD);
      expect(await hold(job.id, 'o1', 200, line)).toBe(DeepJobHoldResult.HELD);
      expect(await hold(job.id, 'o2', 101, line)).toBe(DeepJobHoldResult.NO_ROOM);
      await charges.settle(job.id, 'o1', 50);
      expect(await hold(job.id, 'o3', 100, line)).toBe(DeepJobHoldResult.HELD);
      await charges.release(job.id, 'o3');

      expect((await charges.optionUsageOf(job.id)).get(line.lineKey)).toBe(50n);
      expect(await charges.optionTotals(job.id)).toEqual([
        { key: line.lineKey, costMicroUsd: 50, tried: 2, done: 1 },
      ]);
    });

    it('refuses options on a job without a limit', async () => {
      const job = await running({ optionCaps: options, maxCostMicroUsd: null });

      expect(await hold(job.id, 'a', 1)).toBe(DeepJobHoldResult.NO_ROOM);
    });
  });

  describe('ResearchJobReportChargeRepository', () => {
    const rates = { inputPerMillionMicroUsd: 1 } as never;
    const writing = (over = {}) =>
      running({
        status: ResearchJobStatus.WRITING,
        leaseToken: null,
        finalizationReserveMicroUsd: 500n,
        ...over,
      });
    const ask = (jobId: string, maxMicroUsd: number, over = {}) =>
      reportCharges.hold({
        jobId,
        operationId: randomUUID(),
        maxMicroUsd,
        modelRates: rates,
        ...over,
      });

    it('pays from the reserve, once per operation, and gives back what was not used', async () => {
      const job = await writing();
      const operationId = randomUUID();

      const granted = await ask(job.id, 400, { operationId });
      expect(granted.result).toBe(DeepJobHoldResult.HELD);
      expect((await ask(job.id, 1, { operationId })).result).toBe(DeepJobHoldResult.REPEAT);
      expect((await ask(job.id, 101)).result).toBe(DeepJobHoldResult.NO_ROOM);
      expect(await jobOf(job.id)).toMatchObject({
        heldMicroUsd: 400n,
        finalizationReserveMicroUsd: 100n,
      });
      expect(await reportCharges.countHeld(job.id)).toBe(1);
      const grantId = 'grantId' in granted ? granted.grantId : '';
      expect(await reportCharges.find(job.id, { grantId })).toMatchObject({
        operationId,
        maxMicroUsd: 400n,
        modelRates: rates,
      });
      expect((await reportCharges.find(job.id, { operationId }))?.id).toBe(grantId);
      expect(await reportCharges.find(randomUUID(), { grantId })).toBeNull();

      await charges.settle(job.id, operationId, 150);
      expect(await jobOf(job.id)).toMatchObject({
        heldMicroUsd: 0n,
        costMicroUsd: 150n,
        finalizationReserveMicroUsd: 350n,
      });
    });

    it('pays an option call from its cap only, and nothing for a job that stopped waiting', async () => {
      const job = await writing({ optionCaps: options });
      const lineKey = DeepResearchPriceLineKey.SECOND_REVIEW;

      expect((await ask(job.id, 200, { lineKey })).result).toBe(DeepJobHoldResult.HELD);
      expect((await ask(job.id, 101, { lineKey })).result).toBe(DeepJobHoldResult.NO_ROOM);
      expect(await reportCharges.countHeld(job.id)).toBe(1);
      expect((await jobOf(job.id))?.finalizationReserveMicroUsd).toBe(500n);

      const done = await writing({ status: ResearchJobStatus.COMPLETED, optionCaps: options });
      expect((await ask(done.id, 1, { lineKey })).result).toBe(DeepJobHoldResult.NO_ROOM);
      expect((await ask(done.id, 1)).result).toBe(DeepJobHoldResult.NO_ROOM);
    });
  });
});
