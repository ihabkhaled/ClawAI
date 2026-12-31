import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AccountDeletionRepository } from '../account-deletion.repository';

describe.skipIf(!specDatabaseUrl)('AccountDeletionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: AccountDeletionRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new AccountDeletionRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  /** One row of each kind for `userId`. */
  const seed = async (userId: string): Promise<string> => {
    const db = prisma.orm.public;
    const pack = await db.ContextPack.create({ userId, ownerUserId: userId, name: 'p' });
    const contextPackId = pack.id;
    await db.ContextPackItem.create({ contextPackId, content: 'i' });
    await db.ContextPackVersion.create({
      contextPackId,
      version: 1,
      payloadJson: {},
      changedBy: userId,
    });
    const use = { contextPackId, userId, threadId: 't', messageId: 'm' };
    await db.ContextPackUsage.create(use);
    await db.ContextPackAttachment.create({
      contextPackId,
      scope: 'THREAD',
      scopeRef: 't',
      attachedBy: userId,
    });
    // Rows this user left on somebody else's pack.
    const foreign = await db.ContextPack.create({ userId: 'x', ownerUserId: 'x', name: 'f' });
    await db.ContextPackUsage.create({ ...use, contextPackId: foreign.id });
    await db.ContextPackAttachment.create({
      contextPackId: foreign.id,
      scope: 'USER',
      scopeRef: userId,
      attachedBy: userId,
    });
    await db.MemoryRecord.create({ userId, type: 'FACT', content: 'c' });
    await db.MemorySuggestion.create({ userId, type: 'FACT', content: 's', confidence: 1 });
    await db.MemoryUsage.create({
      userId,
      memoryId: 'm',
      threadId: 't',
      messageId: 'm',
      score: 1,
    });
    await db.MemoryAuditLog.create({ userId, action: 'CREATED', actor: userId });
    await db.MemoryPreference.create({ userId });
    const insert = prisma.raw.sql`
      INSERT INTO "workspace_object_embeddings"
        ("id","workspace_object_id","user_id","provider","object_type","content_hash","content_snippet","embedding","created_at","updated_at")
      VALUES (${randomUUID()}, ${randomUUID()}, ${userId}, 'p', 'o', 'h', 's',
        array_fill(0, ARRAY[768])::vector, NOW(), NOW())`
      .affectedCount()
      .build();
    await prisma.execute(insert);
    return foreign.id;
  };

  const ALL_GONE = {
    memories: 0,
    suggestions: 0,
    usages: 0,
    auditLogs: 0,
    preferences: 0,
    packs: 0,
    packUsages: 0,
    packAttachments: 0,
    embeddings: 0,
  };

  it('removes every row of one user, leaves the other one and is safe to run twice', async () => {
    const userId = randomUUID();
    const keeper = randomUUID();
    const foreignPack = await seed(userId);
    await seed(keeper);

    expect(await repository.deleteAllForUser(userId)).toEqual({
      memories: 1,
      suggestions: 1,
      usages: 1,
      auditLogs: 1,
      preferences: 1,
      packs: 1,
      packUsages: 1,
      packAttachments: 1,
      embeddings: 1,
    });
    expect(await repository.deleteAllForUser(userId)).toEqual(ALL_GONE);
    expect(await prisma.orm.public.ContextPack.where({ id: foreignPack }).first()).not.toBeNull();
    expect(await repository.deleteAllForUser(keeper)).toMatchObject({ memories: 1, packs: 1 });
  });
});
