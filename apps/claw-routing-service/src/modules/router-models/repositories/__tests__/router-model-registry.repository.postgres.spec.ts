import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainTag, ModalityKind, ModelLifecycle } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type RouterModelRegistryCreate } from '../../types/router-model-registry.types';
import { RouterAdminOverrideRepository } from '../router-admin-override.repository';
import { RouterModelRegistryRepository } from '../router-model-registry.repository';

describe.skipIf(!specDatabaseUrl)('Router model registry repositories on PostgreSQL', () => {
  let repository: RouterModelRegistryRepository;
  let overrides: RouterAdminOverrideRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new RouterModelRegistryRepository(database.prisma);
    overrides = new RouterAdminOverrideRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const model = (
    provider: string,
    modelKey: string,
    over: Partial<RouterModelRegistryCreate> = {},
  ): RouterModelRegistryCreate => ({ provider, modelKey, displayName: modelKey, ...over });
  const keys = (rows: { modelKey: string }[]): string[] => rows.map((row) => row.modelKey).sort();

  it('creates, reads and changes a model with its decimals and lists', async () => {
    const provider = randomUUID();
    const created = await repository.create(
      model(provider, 'a', {
        inputCostPer1M: 1.25,
        parameterCountBillions: 0.5,
        domainTags: [DomainTag.CODING],
      }),
    );

    expect(created).toMatchObject({
      inputCostPer1M: expect.stringContaining('1.25') as string,
      outputCostPer1M: null,
      parameterCountBillions: 0.5,
      domainTags: [DomainTag.CODING],
    });
    expect(await repository.findById(created.id)).toEqual(created);
    expect(await repository.findByProviderAndModelKey(provider, 'a')).toEqual(created);
    expect(await repository.findById('missing')).toBeNull();
    expect(await repository.findByProviderAndModelKey(provider, 'b')).toBeNull();
    await expect(repository.create(model(provider, 'a'))).rejects.toThrow(/duplicate|unique/i);

    const updated = await repository.update(created.id, { family: 'f' });
    expect(updated).toMatchObject({ family: 'f', parameterCountBillions: 0.5 });
    const patched = await repository.patchIntelligence(created.id, { bestFor: ['code'] });
    expect(patched.bestFor).toEqual(['code']);
    expect(patched.lastEnrichedAt).toBeInstanceOf(Date);
    expect((await repository.softDelete(created.id)).lifecycle).toBe(ModelLifecycle.REMOVED);
    await expect(repository.update('missing', {})).rejects.toThrow('RouterModelRegistry');
    await expect(repository.softDelete('missing')).rejects.toThrow('RouterModelRegistry');
    await expect(repository.patchIntelligence('missing', {})).rejects.toThrow(
      'RouterModelRegistry',
    );
  });

  it('upserts one model in place, and leaves it alone on an empty update', async () => {
    const provider = randomUUID();
    const first = await repository.upsert(provider, 'm', model(provider, 'm'), {});
    const changed = await repository.upsert(provider, 'm', model(provider, 'm'), {
      displayName: 'New',
    });
    const kept = await repository.upsert(
      provider,
      'm',
      model(provider, 'm', { displayName: 'x' }),
      {},
    );

    expect(changed).toMatchObject({ id: first.id, displayName: 'New' });
    expect(kept).toMatchObject({ id: first.id, displayName: 'New' });
  });

  it('applies a batch of new, changed and unchanged rows', async () => {
    const provider = randomUUID();
    const other = randomUUID();
    await repository.create(model(provider, 'changed'));
    await repository.create(model(provider, 'same'));
    await repository.create(model(other, 'enriched'));
    const row = (
      owner: string,
      modelKey: string,
      state: 'NEW' | 'SAME' | 'CHANGED',
      update: Partial<RouterModelRegistryCreate> = {},
    ): Parameters<RouterModelRegistryRepository['upsertMany']>[0][number] => ({
      provider: owner,
      modelKey,
      create: model(owner, modelKey),
      update,
      state,
    });

    await repository.upsertMany([
      row(provider, 'new', 'NEW'),
      row(provider, 'changed', 'CHANGED', { displayName: 'Changed', outputCostPer1M: 2 }),
      row(provider, 'same', 'SAME'),
      row(other, 'enriched', 'SAME', { lastEnrichedAt: new Date() }),
    ]);

    const found = await repository.findManyByKeys([
      { provider, modelKey: 'new' },
      { provider, modelKey: 'changed' },
      { provider, modelKey: 'same' },
      { provider: other, modelKey: 'enriched' },
      { provider: other, modelKey: 'new' },
    ]);
    const byKey = new Map(found.map((entry) => [entry.modelKey, entry]));
    expect(keys(found)).toEqual(['changed', 'enriched', 'new', 'same']);
    expect(byKey.get('changed')?.displayName).toBe('Changed');
    expect(byKey.get('same')?.lastSyncedAt).toBeInstanceOf(Date);
    expect(byKey.get('same')?.lastEnrichedAt).toBeNull();
    expect(byKey.get('enriched')?.lastEnrichedAt).toBeInstanceOf(Date);
    expect(await repository.findManyByKeys([])).toEqual([]);
    await repository.upsertMany([]);
  });

  it('lists a provider with filters and search, and leaves removed rows out of catalogues', async () => {
    const provider = randomUUID();
    await repository.create(model(provider, 'b-model', { family: 'Llama' }));
    await repository.create(model(provider, 'a-model', { isLocal: true }));
    await repository.create(
      model(provider, 'gone', { lifecycle: ModelLifecycle.REMOVED, contextWindowTokens: 10 }),
    );
    const page = { provider, skip: 0, take: 10 };

    expect((await repository.list({ ...page, take: 2 })).items.map((m) => m.modelKey)).toEqual([
      'a-model',
      'b-model',
    ]);
    expect((await repository.list({ ...page, take: 1 })).total).toBe(3);
    expect(keys((await repository.list({ ...page, search: 'llam' })).items)).toEqual(['b-model']);
    expect(keys((await repository.list({ ...page, isLocal: true })).items)).toEqual(['a-model']);
    expect((await repository.list({ ...page, lifecycle: ModelLifecycle.REMOVED })).total).toBe(1);
    const own = (rows: { provider: string; modelKey: string }[]): string[] =>
      rows.filter((row) => row.provider === provider).map((row) => row.modelKey);
    expect(own(await repository.listCatalogEntries())).toEqual(['a-model', 'b-model']);
    expect(own(await repository.listSizeRows())).toEqual(['a-model', 'b-model']);
  });

  it('offers execution candidates by modality, domain and exclusions', async () => {
    const provider = randomUUID();
    const text = [ModalityKind.TEXT];
    const add = (modelKey: string, over: Partial<RouterModelRegistryCreate>): Promise<unknown> =>
      repository.create(
        model(provider, modelKey, { modalitiesIn: text, modalitiesOut: text, ...over }),
      );
    await add('text', {});
    await add('vision-code', {
      modalitiesIn: [ModalityKind.TEXT, ModalityKind.IMAGE_INPUT],
      domainTags: [DomainTag.CODING],
    });
    await add('painter', { modalitiesOut: [ModalityKind.IMAGE_OUTPUT] });
    await add('router', { isRouterOnly: true });
    await add('off', { lifecycle: ModelLifecycle.DISABLED });
    await add('mute', { isExecutionCapable: false });
    const find = async (
      filter: Parameters<RouterModelRegistryRepository['findExecutionCandidates']>[0],
    ): Promise<string[]> =>
      keys(
        (await repository.findExecutionCandidates(filter)).filter(
          (row) => row.provider === provider,
        ),
      );

    expect(await find({})).toEqual(['text', 'vision-code']);
    expect(await find({ includeMediaOutput: true })).toEqual(['painter', 'text', 'vision-code']);
    expect(await find({ requiredModalitiesOut: [ModalityKind.IMAGE_OUTPUT] })).toEqual(['painter']);
    expect(await find({ requiredModalitiesIn: [ModalityKind.IMAGE_INPUT] })).toEqual([
      'vision-code',
    ]);
    expect(await find({ domain: DomainTag.CODING })).toEqual(['vision-code']);
    expect(await find({ excludeRouterOnly: false })).toEqual(['router', 'text', 'vision-code']);
    expect(await find({ excludeProviders: [provider] })).toEqual([]);
  });

  it('pins one override per field, deactivates and revives it', async () => {
    const { id: profileId } = await repository.create(model(randomUUID(), 'o'));
    const pin = (
      fieldValue: unknown,
    ): ReturnType<RouterAdminOverrideRepository['upsertOverride']> =>
      overrides.upsertOverride({ profileId, fieldName: 'family', fieldValue, setBy: 'admin' });
    const first = await pin('x');
    await overrides.upsertOverride({
      profileId,
      fieldName: 'notes',
      fieldValue: { a: 1 },
      reason: 'why',
      setBy: 'admin',
    });

    expect((await pin('y')).id).toBe(first.id);
    await overrides.deactivate(profileId, 'family');

    expect(await overrides.listByProfileId(profileId)).toMatchObject([
      { fieldName: 'notes', fieldValue: { a: 1 }, reason: 'why' },
    ]);
    expect(await overrides.listByProfileId(profileId, false)).toHaveLength(2);
    expect(await overrides.listActiveFields([profileId])).toEqual([
      { profileId, fieldName: 'notes' },
    ]);
    expect(await overrides.listActiveFields([])).toEqual([]);
    expect((await pin('z')).isActive).toBe(true);
  });
});
