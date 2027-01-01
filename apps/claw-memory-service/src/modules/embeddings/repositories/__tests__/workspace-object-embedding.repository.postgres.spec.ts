import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { WorkspaceObjectEmbeddingRepository } from '../workspace-object-embedding.repository';

const axis = (index: number): number[] =>
  Array.from({ length: 768 }, (_, at) => (at === index ? 1 : 0));

describe.skipIf(!specDatabaseUrl)('WorkspaceObjectEmbeddingRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: WorkspaceObjectEmbeddingRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new WorkspaceObjectEmbeddingRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const put = async (
    userId: string,
    workspaceObjectId: string,
    provider: string,
    at: number,
    snippet = 'first',
  ): Promise<void> =>
    repository.upsert({
      workspaceObjectId,
      userId,
      provider,
      objectType: 'issue',
      contentHash: 'h1',
      contentSnippet: snippet,
      embedding: axis(at),
    });

  it('keeps one row per object and hash, overwriting it on conflict, then deletes it', async () => {
    const userId = randomUUID();
    const objectId = randomUUID();
    await put(userId, objectId, 'github', 0);
    const first = await repository.findExistingHash(objectId, 'h1');
    await put(userId, objectId, 'jira', 1, 'second');
    const second = await repository.findExistingHash(objectId, 'h1');

    expect(second).toMatchObject({ id: first?.id, provider: 'jira', contentSnippet: 'second' });
    expect(second).not.toHaveProperty('embedding');
    expect(await repository.findExistingHash(objectId, 'other')).toBeNull();
    await repository.deleteByObjectId(objectId);
    expect(await repository.findExistingHash(objectId, 'h1')).toBeNull();
  });

  it('ranks the user own embeddings, optionally for some providers only', async () => {
    const userId = randomUUID();
    const near = randomUUID();
    const far = randomUUID();
    await put(userId, far, 'jira', 1);
    await put(userId, near, 'github', 0);
    await put(randomUUID(), randomUUID(), 'github', 0);

    const all = await repository.cosineSearch({ userId, queryVector: axis(0), topK: 10 });
    expect(all.map((row) => [row.workspaceObjectId, row.score])).toEqual([
      [near, 1],
      [far, 0],
    ]);
    const jira = await repository.cosineSearch({
      userId,
      queryVector: axis(0),
      topK: 10,
      providers: ['jira', "x'y"],
    });
    expect(jira.map((row) => row.workspaceObjectId)).toEqual([far]);
    expect(
      await repository.cosineSearch({ userId, queryVector: axis(0), topK: 1, providers: [] }),
    ).toHaveLength(1);
  });
});
