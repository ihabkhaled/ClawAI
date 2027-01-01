import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreateConnectorData } from '../../types/connectors.types';
import { ConnectorsRepository } from '../connectors.repository';
import { ModelEventsRepository } from '../model-events.repository';

describe.skipIf(!specDatabaseUrl)('Connectors and model events on PostgreSQL', () => {
  let repository: ConnectorsRepository;
  let events: ModelEventsRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new ConnectorsRepository(prisma);
    events = new ModelEventsRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const definition = (over: Record<string, unknown> = {}) =>
    prisma.orm.public.ConnectorProviderDefinition.create({
      key: `K_${randomUUID()}`.toUpperCase(),
      displayName: 'Custom',
      adapterFamily: 'OPENAI_COMPATIBLE',
      ...over,
    });
  const connect = (over: Partial<CreateConnectorData> = {}) =>
    repository.create({ name: randomUUID(), provider: 'MISTRAL', authType: 'API_KEY', ...over });

  it('creates a connector, marks its definition used, and reads it with counts', async () => {
    const custom = await definition();
    const connector = await connect({ providerDefinitionId: custom.id });

    const used = await prisma.orm.public.ConnectorProviderDefinition.where({
      id: custom.id,
    }).first();
    expect(used?.everConnected).toBe(true);
    expect(await repository.findById(connector.id)).toMatchObject({
      status: 'UNKNOWN',
      providerDefinition: { key: custom.key, displayName: 'Custom' },
    });
    expect((await repository.update(connector.id, { region: 'eu' })).region).toBe('eu');
    expect((await repository.delete(connector.id)).id).toBe(connector.id);
    expect(await repository.findById(connector.id)).toBeNull();
    await expect(repository.delete(connector.id)).rejects.toThrow('Connector');
  });

  it('keeps nothing when the definition of a new connector does not exist', async () => {
    const name = randomUUID();

    await expect(connect({ name, providerDefinitionId: randomUUID() })).rejects.toThrow();
    expect(await repository.countAll({ search: name })).toBe(0);
  });

  it('pages newest first and filters by name ignoring case', async () => {
    const tag = randomUUID();
    const first = await connect({ name: `${tag} one` });
    const second = await connect({ name: `${tag} two`, provider: 'COHERE' });
    const search = tag.toUpperCase();

    const all = await repository.findAll({ search }, 1, 10);
    expect(all.map((row) => row.id)).toEqual([second.id, first.id]);
    expect(await repository.findAll({ search }, 2, 1)).toHaveLength(1);
    expect(await repository.countAll({ search, provider: 'COHERE', isEnabled: true })).toBe(1);
    expect(await repository.countAll({ search, status: 'DOWN' })).toBe(0);
  });

  it('matches %, _ and backslash in a name search as plain characters', async () => {
    const tag = randomUUID();
    const literal = await connect({ name: `${tag}_50%\\x` });
    await connect({ name: `${tag}a500x` });

    const found = await repository.findAll({ search: `${tag}_50%\\` }, 1, 10);
    expect(found.map((row) => row.id)).toEqual([literal.id]);
  });

  it('uses only enabled connectors with an active or no definition', async () => {
    const active = await definition();
    const inactive = await definition({ isActive: false });
    const custom = await connect({
      provider: 'CUSTOM_OPENAI_COMPATIBLE',
      providerDefinitionId: active.id,
    });
    const dormant = await connect({
      provider: 'CUSTOM_OPENAI_COMPATIBLE',
      providerDefinitionId: inactive.id,
      isPayAsYouGo: true,
    });
    const plain = await connect({ provider: 'SAMBANOVA' });
    await repository.update((await connect({ provider: 'SAMBANOVA' })).id, { isEnabled: false });

    expect((await repository.findByProvider('SAMBANOVA'))?.id).toBe(plain.id);
    expect((await repository.findByProvider(active.key.toLowerCase()))?.id).toBe(custom.id);
    expect(await repository.findByProvider(inactive.key)).toBeNull();
    expect(await repository.findByProvider('AUTO')).toBeNull();
    const enabled = (await repository.findEnabled()).map((row) => row.id);
    expect(enabled).toEqual(expect.arrayContaining([custom.id, plain.id]));
    expect(enabled).not.toContain(dormant.id);
    const snapshot = await repository.findEnabledHealthSnapshotRows();
    expect(snapshot).toContainEqual({ provider: active.key, status: 'UNKNOWN', isLocal: false });
    expect(snapshot.map((row) => row.provider)).not.toContain(inactive.key);
    const payg = await repository.findPaygPolicyRows();
    expect(payg).toContainEqual({ provider: active.key, isEnabled: true, isPayAsYouGo: false });
    expect(payg).toContainEqual({ provider: inactive.key, isEnabled: false, isPayAsYouGo: true });
  });

  it('records model events and returns the newest of one model on the given connectors', async () => {
    const connector = await connect();
    const event = {
      connectorId: connector.id,
      modelKey: 'm',
      type: 'KIND_CHANGED' as const,
      beforeKind: 'CHAT' as const,
      afterKind: 'TOOL' as const,
    };

    expect(await events.createMany([])).toBe(0);
    await events.createMany([{ ...event, reason: 'first' }]);
    expect(await events.createMany([{ ...event, reason: 'second' }])).toBe(1);
    const recent = await events.findRecent([connector.id], 'm', 1);
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({ reason: 'second', beforeExposure: null, afterKind: 'TOOL' });
    expect(await events.findRecent([randomUUID()], 'm', 5)).toEqual([]);
  });
});
