import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CandidateStatus,
  DownloadStatus,
  ModelCategory,
  type ModelDiscoveryCandidateCreateInput,
} from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { DiscoveryCandidateRepository } from '../discovery-candidate.repository';

describe.skipIf(!specDatabaseUrl)('DiscoveryCandidateRepository on PostgreSQL', () => {
  let repository: DiscoveryCandidateRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new DiscoveryCandidateRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const newRun = async (): Promise<string> => {
    const source = await prisma.orm.public.DiscoverySource.create({
      name: randomUUID(),
      type: 'MANUAL',
      baseUrl: 'http://source.test',
    });
    return (await prisma.orm.public.ModelDiscoveryRun.create({ sourceId: source.id })).id;
  };

  const candidate = (
    runId: string,
    name: string,
    over: Partial<ModelDiscoveryCandidateCreateInput> = {},
  ): ModelDiscoveryCandidateCreateInput => ({
    runId,
    name,
    tag: 'latest',
    displayName: name,
    ollamaName: `${name}-${runId}`,
    suggestedCategory: ModelCategory.CODING,
    ...over,
  });

  it('inserts in bulk and skips what the run already holds', async () => {
    const runId = await newRun();

    expect(await repository.bulkCreate([])).toBe(0);
    expect(await repository.bulkCreate([candidate(runId, 'a'), candidate(runId, 'b')])).toBe(2);
    expect(await repository.bulkCreate([candidate(runId, 'a'), candidate(runId, 'c')])).toBe(1);
  });

  it('lists a run by confidence then name, and pages a filtered search by status', async () => {
    const runId = await newRun();
    await repository.bulkCreate([
      candidate(runId, 'low', { confidence: 0.1 }),
      candidate(runId, 'b-high', { confidence: 0.9 }),
      candidate(runId, 'a-high', { confidence: 0.9 }),
      candidate(runId, 'approved', {
        confidence: 1,
        status: CandidateStatus.APPROVED,
        suggestedCategory: ModelCategory.REASONING,
        downloadStatus: DownloadStatus.AVAILABLE,
        description: 'Very Special',
      }),
    ]);
    const names = (rows: { name: string }[]): string[] => rows.map((row) => row.name);

    expect(names(await repository.findByRunId(runId))).toEqual([
      'approved',
      'a-high',
      'b-high',
      'low',
    ]);
    const first = await repository.findAll({ runId, page: 1, pageSize: 3 });
    expect(first).toMatchObject({ total: 4, page: 1, pageSize: 3 });
    expect(names(first.data)).toEqual(['a-high', 'b-high', 'low']);
    expect(names((await repository.findAll({ runId, page: 2, pageSize: 3 })).data)).toEqual([
      'approved',
    ]);
    const filtered = await repository.findAll({
      runId,
      status: CandidateStatus.APPROVED,
      category: ModelCategory.REASONING,
      downloadStatus: DownloadStatus.AVAILABLE,
      search: '  very special ',
      page: 1,
      pageSize: 10,
    });
    expect(names(filtered.data)).toEqual(['approved']);
    expect(filtered.total).toBe(1);
  });

  it('records each decision and refuses an unknown candidate', async () => {
    const runId = await newRun();
    await repository.bulkCreate([candidate(runId, 'x')]);
    const [row] = await repository.findByRunId(runId);
    const id = row?.id ?? '';
    const rejectedBefore = await repository.countByStatus(CandidateStatus.REJECTED);

    expect(
      await repository.updateStatus(id, CandidateStatus.APPROVED, { description: 'ok' }),
    ).toMatchObject({ status: CandidateStatus.APPROVED, description: 'ok' });
    expect(await repository.markImported(id, 'entry-1')).toMatchObject({
      status: CandidateStatus.IMPORTED,
      importedEntryId: 'entry-1',
    });
    expect(await repository.markDuplicate(id, 'other')).toMatchObject({ duplicateOfId: 'other' });
    expect(await repository.markDuplicate(id)).toMatchObject({
      status: CandidateStatus.DUPLICATE,
      duplicateOfId: null,
    });
    expect(await repository.markRejected(id, 'too small')).toMatchObject({
      status: CandidateStatus.REJECTED,
      rejectionReason: 'too small',
    });
    expect(await repository.countByStatus(CandidateStatus.REJECTED)).toBe(rejectedBefore + 1);
    expect((await repository.findById(id))?.description).toBe('ok');
    await expect(repository.markRejected('missing', 'no')).rejects.toThrow(
      'ModelDiscoveryCandidate',
    );
  });

  it('finds the newest candidate of an Ollama name without case', async () => {
    const runId = await newRun();
    const ollamaName = `model-${randomUUID()}`;
    await repository.bulkCreate([
      candidate(runId, 'old', { ollamaName, createdAt: new Date('2020-01-01') }),
      candidate(runId, 'new', { ollamaName, createdAt: new Date('2021-01-01') }),
    ]);

    expect((await repository.findByOllamaName(ollamaName.toUpperCase()))?.name).toBe('new');
  });

  it('deletes old candidates except the kept statuses', async () => {
    const runId = await newRun();
    const createdAt = new Date('1990-01-01');
    await repository.bulkCreate([
      candidate(runId, 'old', { createdAt }),
      candidate(runId, 'kept', { createdAt, status: CandidateStatus.IMPORTED }),
      candidate(runId, 'fresh'),
    ]);

    await repository.deleteOlderThan(new Date('2000-01-01'), [CandidateStatus.IMPORTED]);

    const left = (await repository.findByRunId(runId)).map((row) => row.name);
    expect(left.sort()).toEqual(['fresh', 'kept']);
  });
});
