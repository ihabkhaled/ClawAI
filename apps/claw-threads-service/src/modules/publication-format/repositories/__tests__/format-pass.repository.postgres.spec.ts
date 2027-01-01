import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedPublication } from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { FormatPassRepository } from '../format-pass.repository';

describe.skipIf(!specDatabaseUrl)('FormatPassRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: FormatPassRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new FormatPassRepository(prisma, undefined as never);
  });

  afterAll(async () => close());

  it('settles a pending pass once', async () => {
    const { id, ownerId } = await seedPublication(prisma);
    const pass = await prisma.orm.public.ThreadFormatPass.create({
      publicationId: id,
      ownerId,
      revisionId: 'r1',
      idempotencyKey: randomUUID(),
      status: 'PENDING',
    });

    await repository.complete(pass.id, { status: 'FORMATTED' as never, code: null, markdown: 'm' });
    await repository.complete(pass.id, { status: 'FAILED' as never, code: 'X', markdown: null });

    expect(await prisma.orm.public.ThreadFormatPass.where({ id: pass.id }).first()).toMatchObject({
      status: 'FORMATTED',
      resultMarkdown: 'm',
    });
  });
});
