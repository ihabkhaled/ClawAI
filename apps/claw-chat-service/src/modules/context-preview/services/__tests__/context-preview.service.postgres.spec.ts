import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ContextPreviewService } from '../context-preview.service';

describe.skipIf(!specDatabaseUrl)('ContextPreviewService thread access on PostgreSQL', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('refuses a missing thread and somebody else thread', async () => {
    const service = new ContextPreviewService(prisma);
    const { id } = await prisma.orm.public.ChatThread.create({ userId: randomUUID() });

    await expect(service.preview('missing', 'u', {} as never)).rejects.toThrow('ChatThread');
    await expect(service.preview(id, randomUUID(), {} as never)).rejects.toThrow(
      'do not have access',
    );
  });
});
