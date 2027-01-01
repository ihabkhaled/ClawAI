import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { WorkspaceProvider } from '../../../../common/enums/workspace-provider.enum';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { ProviderAppConfigRepository } from '../provider-app-config.repository';
import { ProviderDefinitionRepository } from '../provider-definition.repository';
import { SyncCadenceRepository } from '../sync-cadence.repository';

describe.skipIf(!specDatabaseUrl)('provider registry repositories on PostgreSQL', () => {
  let definitions: ProviderDefinitionRepository;
  let configs: ProviderAppConfigRepository;
  let cadences: SyncCadenceRepository;
  let close: () => Promise<void>;
  let forgetCadence: (provider: 'CLICKUP') => Promise<unknown>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    definitions = new ProviderDefinitionRepository(database.prisma);
    configs = new ProviderAppConfigRepository(database.prisma);
    cadences = new SyncCadenceRepository(database.prisma);
    forgetCadence = (provider) =>
      Promise.resolve(
        database.prisma.orm.public.SyncCadenceDefault.where({ provider }).deleteAndCount(),
      );
    close = database.close;
  });

  afterAll(async () => close());

  it('upserts one definition per provider with its enum lists, and manages app configs', async () => {
    const data = {
      provider: 'FIGMA',
      displayName: 'Figma',
      authModes: ['OAUTH2', 'PAT'],
      defaultAuthMode: 'OAUTH2',
      configSchema: { fields: [] },
      supportedObjects: ['FILE', 'COMMENT'],
      supportedActions: ['POST_FIGMA_COMMENT'],
      adapterKey: 'figma',
    } as const;

    const created = await definitions.upsert('FIGMA', {
      ...data,
      authModes: [...data.authModes],
      supportedObjects: [...data.supportedObjects],
      supportedActions: [...data.supportedActions],
    });
    const updated = await definitions.upsert('FIGMA', {
      ...data,
      displayName: 'Figma 2',
      authModes: ['PAT'],
      supportedObjects: [],
      supportedActions: [...data.supportedActions],
    });

    expect(created.authModes).toEqual(['OAUTH2', 'PAT']);
    expect(updated.id).toBe(created.id);
    expect(await definitions.findByProvider('FIGMA')).toMatchObject({
      displayName: 'Figma 2',
      authModes: ['PAT'],
      supportedObjects: [],
      supportedActions: ['POST_FIGMA_COMMENT'],
    });
    expect((await definitions.findById(created.id))?.provider).toBe('FIGMA');
    expect((await definitions.findAll()).map((d) => d.id)).toContain(created.id);

    const name = uid('app');
    const config = await configs.create({
      provider: 'FIGMA',
      definitionId: created.id,
      name,
      authMode: 'PAT',
      scopes: ['a'],
      createdBy: uid('admin'),
    });
    expect(config).toMatchObject({ status: 'DRAFT', scopes: ['a'], publicConfig: {} });
    expect(await configs.findById(config.id)).toEqual(config);
    expect((await configs.findByProviderAndName('FIGMA', name))?.id).toBe(config.id);
    expect((await configs.findAll('FIGMA')).map((c) => c.id)).toContain(config.id);
    expect((await configs.findAll()).map((c) => c.id)).toContain(config.id);
    expect((await configs.update(config.id, { status: 'READY' })).status).toBe('READY');
    await configs.delete(config.id);
    await expect(configs.delete(config.id)).rejects.toThrow('WorkspaceProviderAppConfig');
    await expect(configs.update(config.id, {})).rejects.toThrow();
  });

  it('keeps the admin cadence on a later seed but refreshes the capability flags', async () => {
    const provider = 'CLICKUP' as WorkspaceProvider;
    const config = {
      provider,
      intervalSeconds: 300,
      backfillWindowDays: 14,
      priority: 10,
      supportsDeltaSync: false,
      supportsWebhookSync: false,
      nativeCursorKind: null,
    };

    // A migration seeds this row; the first upsert below must take the create path.
    await forgetCadence('CLICKUP');
    expect(await cadences.findByProvider(provider)).toBeNull();
    await cadences.upsertDefault(config);
    await cadences.upsertDefault({
      ...config,
      intervalSeconds: 999,
      supportsDeltaSync: true,
      nativeCursorKind: 'token',
    });

    const expected = { ...config, supportsDeltaSync: true, nativeCursorKind: 'token' };
    expect(await cadences.findByProvider(provider)).toEqual(expected);
    expect(await cadences.findAll()).toContainEqual(expected);
  });
});
