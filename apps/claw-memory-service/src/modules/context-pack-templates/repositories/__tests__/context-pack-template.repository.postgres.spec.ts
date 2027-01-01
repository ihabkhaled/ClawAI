import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { TemplatePayload } from '../../types/context-pack-template.types';
import { ContextPackTemplateRepository } from '../context-pack-template.repository';

const payload = (text: string): TemplatePayload =>
  ({ items: [{ itemType: 'TEXT', content: text }] }) as TemplatePayload;

describe.skipIf(!specDatabaseUrl)('ContextPackTemplateRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ContextPackTemplateRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ContextPackTemplateRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('creates a system template once and updates it after', async () => {
    const name = randomUUID();
    const category = randomUUID();
    const first = await repository.upsertSystem(name, 'd1', category, payload('one'));
    const second = await repository.upsertSystem(name, 'd2', category, payload('two'));

    expect(second).toMatchObject({ id: first.id, isSystem: true, description: 'd2' });
    expect((await repository.findById(first.id))?.payloadJson).toEqual(payload('two'));
    expect(await repository.findById('missing')).toBeNull();
  });

  it('lists a category with system templates first, then by name', async () => {
    const category = randomUUID();
    const own = await prisma.orm.public.ContextPackTemplate.create({
      name: 'a-own',
      category,
      payloadJson: {},
    });
    const z = await repository.upsertSystem(`z-${category}`, 'd', category, payload('z'));
    const b = await repository.upsertSystem(`b-${category}`, 'd', category, payload('b'));

    expect((await repository.list(category)).map((row) => row.id)).toEqual([b.id, z.id, own.id]);
    expect((await repository.list()).map((row) => row.id)).toEqual(
      expect.arrayContaining([b.id, z.id, own.id]),
    );
  });
});
