import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchJobStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { runLedgerKey } from '../../../governance/utilities/spend-cost.utility';
import { DeepReportSaveResult } from '../../enums/deep-report-save-result.enum';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import { ResearchJobEvidenceRepository } from '../research-job-evidence.repository';

describe.skipIf(!specDatabaseUrl)('ResearchJobEvidenceRepository on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobEvidenceRepository;
  const now = new Date('2026-12-01T00:00:00.000Z');
  const document = { version: 1 } as never;

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobEvidenceRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const running = (over = {}) =>
    seedJob(database.prisma, {
      status: ResearchJobStatus.RUNNING,
      leaseToken: 'lease',
      ...over,
    });
  const jobOf = (id: string) => database.prisma.orm.public.ResearchJob.where({ id }).first();
  const addSource = (jobId: string, name: string, over: object = {}) =>
    database.prisma.orm.public.ResearchJobSource.create({
      jobId,
      url: name,
      canonicalKey: name,
      host: 'h',
      title: name,
      snippet: 'snippet text',
      query: 'q',
      fetched: true,
      ...over,
    });

  it('saves the plan and stage for the lease holder only', async () => {
    const job = await running();
    await repo.addCost(job.id, 25);

    expect(
      await repo.savePlan({ jobId: job.id, leaseToken: 'x', document, stage: 'A' }),
    ).toBeNull();
    expect(
      await repo.savePlan({
        jobId: job.id,
        leaseToken: 'lease',
        document,
        stage: 'SEARCHING',
        columns: { language: 'ar', languages: ['ar', 'en'], countries: ['eg'] },
      }),
    ).toMatchObject({ stage: 'SEARCHING', languages: ['ar', 'en'], costMicroUsd: 25n });
    expect(await repo.saveStage(job.id, 'x', 'GAPS')).toBe(false);
    expect(await repo.saveStage(job.id, 'lease', 'GAPS')).toBe(true);
    await repo.savePlanDocument(job.id, document);
    expect((await jobOf(job.id))?.stage).toBe('GAPS');
  });

  it('notes each page once and reads the evidence back', async () => {
    const job = await running();
    await database.prisma.orm.public.ResearchJobSource.where({ jobId: job.id }).deleteAndCount();
    const noted = await addSource(job.id, 'noted', { score: 2 });
    const plain = await addSource(job.id, 'plain', { score: 1 });

    expect((await repo.pagesWithoutNote(job.id, 1)).map((row) => row.id)).toEqual([noted.id]);
    const results = [
      { id: noted.id, note: 'no\u0000te' },
      { id: plain.id, note: '' },
    ];
    expect(await repo.saveNotes(job.id, 'other', results)).toBeNull();
    expect(await repo.saveNotes(job.id, 'lease', results)).toBe(1);
    expect((await jobOf(job.id))?.notesWritten).toBe(1);
    expect(await repo.saveNotes(job.id, 'lease', [{ id: noted.id, note: '' }])).toBe(0);
    expect(await repo.countTried(job.id)).toBe(2);
    expect(await repo.pagesWithoutNote(job.id, 5)).toEqual([]);
    const texts = await repo.evidenceTexts(job.id, 7);
    expect(texts.map((row) => row.text).sort()).toEqual(['noted note', 'plain snippet']);
    expect((await repo.sourcesForEvidence(job.id)).map((row) => row.id)).toEqual([
      noted.id,
      plain.id,
    ]);
  });

  it('hands a job over to the writer once, numbering its sources and closing its run', async () => {
    const job = await running({ costMicroUsd: 70n });
    await database.prisma.orm.public.ResearchCostEntry.create({
      ledgerKey: runLedgerKey(job.runId),
      origin: 'RUN',
      userId: job.userId,
      heldMicroUsd: 50n,
    });
    const source = await addSource(job.id, 'cited');
    const handOver = {
      job,
      leaseToken: 'lease',
      stopReason: 'DONE',
      now,
      document,
      numbers: new Map([[source.id, 1]]),
      bundle: { items: [] } as never,
    };

    expect(await repo.handOver({ ...handOver, leaseToken: 'x' })).toBe(false);
    expect(await repo.handOver(handOver)).toBe(true);

    expect(await jobOf(job.id)).toMatchObject({
      status: ResearchJobStatus.WRITING,
      reportRequestedAt: now,
      leaseToken: null,
    });
    expect(await repo.citationNumbers(job.id)).toEqual([1]);
    const entry = await database.prisma.orm.public.ResearchCostEntry.where({
      ledgerKey: runLedgerKey(job.runId),
    }).first();
    expect(entry).toMatchObject({ status: 'COMPLETED', costMicroUsd: 70n, heldMicroUsd: 0n });
    const run = await database.prisma.orm.public.ResearchRun.where({ id: job.runId }).first();
    expect(run).toMatchObject({ status: 'COMPLETED', bundle: { items: [] } });
    expect((await repo.listWriting(1000)).map((row) => row.id)).toContain(job.id);
    await database.prisma.orm.public.ResearchJob.where({ id: job.id }).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });
  });

  it('keeps the first report, whether the job still waits or ended without one', async () => {
    const report = (id: string, partial = false) => ({
      id,
      markdown: '# rep\u0000ort',
      provider: 'p',
      model: 'm',
      wordCount: 2,
      partial,
      now,
    });
    const writing = await seedJob(database.prisma, { status: ResearchJobStatus.WRITING });
    const late = await seedJob(database.prisma, { status: ResearchJobStatus.WRITING });
    const queued = await seedJob(database.prisma, { status: ResearchJobStatus.CANCELLED });

    expect(await repo.saveReport(report(writing.id))).toBe(DeepReportSaveResult.APPLIED);
    expect(await repo.saveReport(report(writing.id))).toBe(DeepReportSaveResult.DUPLICATE);
    expect(await jobOf(writing.id)).toMatchObject({
      status: ResearchJobStatus.COMPLETED,
      reportMarkdown: '# report',
      finishedAt: now,
    });
    expect(await repo.endWithoutReport(late.id, 'NO_REPORT', now)).toBe(true);
    expect(await repo.endWithoutReport(late.id, 'NO_REPORT', now)).toBe(false);
    expect(await repo.saveReport(report(late.id, true))).toBe(DeepReportSaveResult.LATE);
    expect(await repo.saveReport(report(queued.id))).toBe(DeepReportSaveResult.WRONG_STATE);
    expect(await repo.saveReport(report(randomUUID()))).toBe(DeepReportSaveResult.WRONG_STATE);
  });

  it('offers enabled outlets of the asked countries only', async () => {
    const country = `c-${randomUUID()}`;
    const add = (domain: string, countries: string[], enabled: boolean) =>
      database.prisma.orm.public.ResearchCatalogSource.create({
        domain: `${domain}-${country}`,
        name: domain,
        homeUrl: 'u',
        countries,
        enabled,
      });
    await add('on', [country, 'zz'], true);
    await add('off', [country], false);
    await add('else', ['zz'], true);

    expect((await repo.catalogRows([country])).map((row) => row.domain)).toEqual([`on-${country}`]);
    expect(await repo.catalogRows([])).toEqual([]);
  });
});
