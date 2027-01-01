import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ProviderDefinitionsRepository } from '../provider-definitions.repository';

describe.skipIf(!specDatabaseUrl)('ProviderDefinitionsRepository on PostgreSQL', () => {
  let repository: ProviderDefinitionsRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new ProviderDefinitionsRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const define = (key: string, over: Record<string, unknown> = {}) =>
    repository.create({ key, displayName: key, adapterFamily: 'OPENAI_COMPATIBLE', ...over });

  it('stores a definition with its defaults, finds it by key and provider, updates and deletes', async () => {
    const key = randomUUID();
    const created = await define(key, {
      connectorProvider: 'CUSTOM_OPENAI_COMPATIBLE',
      capabilityDefaults: { tools: true },
    });

    expect(created).toMatchObject({
      authHeaderName: 'Authorization',
      isActive: true,
      everConnected: false,
      capabilityDefaults: { tools: true },
    });
    expect(await repository.findByKey(key)).toEqual(created);
    expect((await repository.findByConnectorProvider('CUSTOM_OPENAI_COMPATIBLE'))?.id).toBe(
      created.id,
    );
    await expect(define(key)).rejects.toThrow();
    expect((await repository.update(created.id, { description: 'd' })).description).toBe('d');
    expect((await repository.delete(created.id)).id).toBe(created.id);
    expect(await repository.findByKey(key)).toBeNull();
    expect(await repository.findById(created.id)).toBeNull();
    await expect(repository.delete(created.id)).rejects.toThrow('ConnectorProviderDefinition');
    await expect(repository.update(created.id, {})).rejects.toThrow('ConnectorProviderDefinition');
  });

  it('counts each connector’s models', async () => {
    const { id } = await define(randomUUID());
    const connector = await prisma.orm.public.Connector.create({
      name: 'c',
      provider: 'CUSTOM_OPENAI_COMPATIBLE',
      authType: 'API_KEY',
      providerDefinitionId: id,
    });
    await prisma.orm.public.ConnectorModel.create({
      connectorId: connector.id,
      provider: 'CUSTOM_OPENAI_COMPATIBLE',
      modelKey: 'm',
      displayName: 'm',
    });

    expect((await repository.findById(id))?.connectors).toEqual([{ id: connector.id, models: 1 }]);
  });

  it('pages by newest change, filters, and searches three columns ignoring case', async () => {
    const tag = randomUUID();
    const old = await define(`${tag}-old`, { updatedAt: new Date('2020-01-01T00:00:00.000Z') });
    const off = await define(randomUUID(), { displayName: `${tag} Off`, isActive: false });
    const built = await define(randomUUID(), {
      description: `about ${tag}`,
      isBuiltIn: true,
      adapterFamily: 'CODE_MANAGED',
      updatedAt: new Date('2021-01-01T00:00:00.000Z'),
    });
    const search = tag.toUpperCase();
    const ids = async (filters: Record<string, unknown>, page = 1, limit = 10) =>
      (await repository.findPage({ search, ...filters }, page, limit)).map((row) => row.id);

    expect(await ids({})).toEqual([off.id, built.id, old.id]);
    expect(await ids({}, 2, 2)).toEqual([old.id]);
    expect(await ids({ isActive: false })).toEqual([off.id]);
    expect(await ids({ isBuiltIn: true })).toEqual([built.id]);
    expect(await ids({ adapterFamily: 'CODE_MANAGED' })).toEqual([built.id]);
    expect(await repository.count({ search })).toBe(3);
    expect(await repository.count({})).toBeGreaterThanOrEqual(3);
  });

  it('matches %, _ and backslash in a search as plain characters', async () => {
    const tag = randomUUID();
    const literal = await define(`${tag}_100%\\x`);
    await define(`${tag}a1000x`);

    const found = await repository.findPage({ search: `${tag}_100%\\` }, 1, 10);
    expect(found.map((row) => row.id)).toEqual([literal.id]);
  });
});
