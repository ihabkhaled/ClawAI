import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightCostRecordRepository } from '../highlight-cost-record.repository';

describe.skipIf(!specDatabaseUrl)('HighlightCostRecordRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightCostRecordRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightCostRecordRepository(prisma);
  });

  afterAll(async () => close());

  const claim = { take: 500, settleSeconds: 60, retrySeconds: 300 };
  const cost = async (jobId: string, overrides: Record<string, unknown> = {}): Promise<string> => {
    const row = await prisma.orm.public.HighlightProviderCost.create({
      idempotencyKey: randomUUID(),
      jobId,
      provider: 'P',
      model: 'm',
      costMicroUsd: 100n,
      latencyMs: 5,
      createdAt: new Date('2001-01-01'),
      ...overrides,
    });
    return row.id;
  };
  const read = (id: string) => prisma.orm.public.HighlightProviderCost.where({ id }).first();

  it('claims settled rows of finished and deleted jobs once, with their facts', async () => {
    const userId = `user-${randomUUID()}`;
    const done = await seedJob(prisma, { userId, status: 'FAILED', failureCode: 'X' });
    const running = await seedJob(prisma, { userId, status: 'RUNNING' });
    const deleted = randomUUID();
    await prisma.orm.public.HighlightTombstone.create({
      jobId: deleted,
      userId,
      jobCreatedAt: new Date('2001-01-01'),
    });
    const fromDone = await cost(done, { costMicroUsd: null, latencyMs: null, model: null });
    const fromDeleted = await cost(deleted);
    const unfinished = await cost(running);
    const tooNew = await cost(done, { createdAt: new Date() });

    const claimed = await repository.claim(claim);
    const byId = new Map(claimed.map((row) => [row.id, row]));
    expect(byId.get(fromDone)).toMatchObject({
      userId,
      jobStatus: 'FAILED',
      failureCode: 'X',
      costMicroUsd: null,
      latencyMs: null,
      createdAt: new Date('2001-01-01'),
    });
    expect(byId.get(fromDeleted)).toMatchObject({ userId, jobStatus: null, costMicroUsd: 100n });
    expect(byId.has(unfinished)).toBe(false);
    expect(byId.has(tooNew)).toBe(false);
    const second = (await repository.claim(claim)).map((row) => row.id);
    expect(second).not.toContain(fromDone);
  });

  it('gives each cost a share of the paid credit once, never more than was paid', async () => {
    const jobId = await seedJob(prisma, { status: 'COMPLETED' });
    await prisma.orm.public.HighlightUsageCharge.create({
      idempotencyKey: `hlx:${randomUUID()}`,
      userId: 'user-1',
      jobId,
      kind: 'ANALYSIS',
      policyVersion: 1,
      microUsd: 150n,
    });
    const facts = async (id: string) =>
      ({ id, jobId, costMicroUsd: 100n }) as Parameters<
        HighlightCostRecordRepository['coverByCredit']
      >[0];
    const first = await cost(jobId);
    const second = await cost(jobId);

    expect(await repository.coverByCredit(await facts(first))).toBe(100n);
    expect(await repository.coverByCredit(await facts(second))).toBe(50n);
    expect(await repository.coverByCredit(await facts(first))).toBe(100n);
    expect(await repository.coverByCredit(await facts('missing'))).toBe(0n);
  });

  it('marks a row recorded or skipped so it is never claimed again', async () => {
    const jobId = await seedJob(prisma, { status: 'COMPLETED' });
    const recorded = await cost(jobId);
    const skipped = await cost(jobId);

    await repository.markRecorded(recorded);
    await repository.markSkipped(skipped, 'NO_USER');

    expect(await read(recorded)).toMatchObject({ platformRecordDue: false });
    expect((await read(recorded))?.platformRecordedAt).toBeInstanceOf(Date);
    expect(await read(skipped)).toMatchObject({
      platformRecordDue: false,
      platformRecordSkip: 'NO_USER',
    });
    const claimed = (await repository.claim(claim)).map((row) => row.id);
    expect(claimed).not.toContain(recorded);
    expect(claimed).not.toContain(skipped);
  });
});
