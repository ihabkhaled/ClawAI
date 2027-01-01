import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ModelCapability } from '../../../../common/enums/model-capability.enum';
import {
  CandidateStatus,
  DownloadStatus,
  ModelCategory,
  RuntimeType,
} from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type CatalogEntryInput } from '../../types/catalog.types';
import { ModelCatalogRepository } from '../model-catalog.repository';

describe.skipIf(!specDatabaseUrl)('ModelCatalogRepository on PostgreSQL', () => {
  let repository: ModelCatalogRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new ModelCatalogRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const token = (): string => `cat${randomUUID().replaceAll('-', '')}`;

  const entry = (name: string, over: Partial<CatalogEntryInput> = {}): CatalogEntryInput => ({
    name,
    tag: 'latest',
    displayName: name,
    category: ModelCategory.CODING,
    runtime: RuntimeType.OLLAMA,
    ollamaName: `${name}:latest`,
    isRecommended: false,
    capabilities: ['code_generation'],
    ...over,
  });

  const stored = async (name: string): ReturnType<ModelCatalogRepository['findByNameTagRuntime']> =>
    repository.findByNameTagRuntime(name, 'latest', RuntimeType.OLLAMA);

  it('inserts an entry with its lists, size and resolved reference', async () => {
    const name = token();

    await repository.upsertEntry(
      entry(name, {
        sizeBytes: 5_000_000_000n,
        businessCategories: ['legal'],
        hardwareProfiles: ['gpu-8', 'cpu'],
      }),
    );

    const row = await stored(name);
    expect(row).toMatchObject({
      sizeBytes: 5_000_000_000n,
      capabilities: ['code_generation'],
      businessCategories: ['legal'],
      hardwareProfiles: ['gpu-8', 'cpu'],
      downloadStatus: DownloadStatus.UNKNOWN,
    });
    expect(row?.sourceUrl).toContain(name.slice(0, 3));
    expect(await repository.findById(row?.id ?? '')).toEqual(row);
  });

  it('updates the same name, tag and runtime in place and keeps what was left out', async () => {
    const name = token();
    await repository.upsertEntry(entry(name, { description: 'first', parameterCount: '7B' }));
    const first = await stored(name);

    await repository.upsertEntry(entry(name, { displayName: 'Renamed', isRecommended: true }));

    expect(await stored(name)).toMatchObject({
      id: first?.id,
      displayName: 'Renamed',
      isRecommended: true,
      description: 'first',
      parameterCount: '7B',
    });
  });

  it('filters, orders recommended first then by name, and pages', async () => {
    const tag = token();
    await repository.upsertEntry(entry(`${tag}-b`));
    await repository.upsertEntry(entry(`${tag}-a`));
    await repository.upsertEntry(entry(`${tag}-z`, { isRecommended: true }));
    await repository.upsertEntry(entry(`${tag}-r`, { category: ModelCategory.REASONING }));
    const filters = {
      search: tag.toUpperCase(),
      category: ModelCategory.CODING,
      runtime: RuntimeType.OLLAMA,
      downloadStatus: DownloadStatus.UNKNOWN,
    };

    const names = (rows: { name: string }[]): string[] => rows.map((row) => row.name);
    expect(names(await repository.findAll(filters, 1, 2))).toEqual([`${tag}-z`, `${tag}-a`]);
    expect(names(await repository.findAll(filters, 2, 2))).toEqual([`${tag}-b`]);
    expect(await repository.countAll(filters)).toBe(3);
    expect(await repository.countAll({ search: tag })).toBe(4);
    expect(names(await repository.search(tag))).toEqual([
      `${tag}-z`,
      `${tag}-a`,
      `${tag}-b`,
      `${tag}-r`,
    ]);
  });

  it('matches any synonym of a capability and the search browser score', async () => {
    const tag = token();
    await repository.upsertEntry(entry(`${tag}-code`, { capabilities: ['debugging'] }));
    await repository.upsertEntry(entry(`${tag}-see`, { capabilities: ['vision'] }));
    const scored = await stored(`${tag}-see`);
    const updated = await repository.updateSearchBrowserScore(scored?.id ?? '', 0.7, ['tools']);

    expect(updated).toMatchObject({ searchBrowserScore: 0.7, searchBrowserReasons: ['tools'] });
    expect(updated.searchBrowserScoreAt).toBeInstanceOf(Date);
    const found = async (filters: object): Promise<string[]> =>
      (await repository.findAll({ search: tag, ...filters }, 1, 10)).map((row) => row.name);
    expect(await found({ capability: ModelCapability.CODE })).toEqual([`${tag}-code`]);
    expect(await found({ onlySearchBrowser: true })).toEqual([`${tag}-see`]);
    expect(await found({ searchBrowserMinScore: 0.8 })).toEqual([]);
    expect(
      await repository.countAll({ search: tag, capability: ModelCapability.IMAGE_INPUT }),
    ).toBe(1);
  });

  it('asks a hardware profile and a download status for downloadable entries only', async () => {
    const profile = token();
    const name = token();
    await repository.upsertEntry(entry(name, { hardwareProfiles: [profile] }));
    await repository.upsertEntry(
      entry(`${name}-cloud`, { hardwareProfiles: [profile], ollamaName: `${name}:cloud` }),
    );
    await repository.upsertEntry(entry(`${name}-other`, { hardwareProfiles: [`${profile}x`] }));

    const rows = await repository.findByHardwareProfile(profile, RuntimeType.OLLAMA, 10);
    expect(rows.map((row) => row.name)).toEqual([name]);
    const cloud = await repository.listByDownloadStatus(DownloadStatus.CLOUD_ONLY, 1000);
    expect(cloud.map((row) => row.name)).toContain(`${name}-cloud`);
    expect(cloud.map((row) => row.name)).not.toContain(name);
  });

  it('changes the source url only when it differs', async () => {
    const name = token();
    await repository.upsertEntry(entry(name));
    const before = await stored(name);
    const id = before?.id ?? '';

    await repository.updateSourceUrlIfChanged(id, before?.sourceUrl ?? '');
    expect((await repository.findById(id))?.updatedAt).toEqual(before?.updatedAt);

    await repository.updateSourceUrlIfChanged(id, 'https://example.test/model');
    expect((await repository.findById(id))?.sourceUrl).toBe('https://example.test/model');

    await repository.updateById(id, { sourceUrl: null });
    await repository.updateSourceUrlIfChanged(id, 'https://example.test/again');
    expect((await repository.findById(id))?.sourceUrl).toBe('https://example.test/again');
  });

  it('removes only the deprecated Ollama defaults', async () => {
    const kept = token();
    await repository.upsertEntry(entry(kept));
    await repository.upsertEntry(entry('gemma3', { tag: '4b' }));
    await repository.upsertEntry(entry('phi4-mini'));
    await repository.upsertEntry(entry('tinyllama', { runtime: RuntimeType.VLLM }));

    expect(await repository.deleteDeprecatedDefaults()).toBe(2);
    expect(await stored(kept)).not.toBeNull();
    expect(
      await repository.findByNameTagRuntime('tinyllama', 'latest', RuntimeType.VLLM),
    ).not.toBeNull();
  });

  it('looks up by Ollama name without case and lists for dedup and classification', async () => {
    const name = token();
    await repository.upsertEntry(entry(name));

    expect((await repository.findByOllamaName(`${name.toUpperCase()}:LATEST`))?.name).toBe(name);
    expect(await repository.findByOllamaName(token())).toBeNull();
    expect(await repository.findAllForDedup()).toContainEqual({
      name,
      tag: 'latest',
      ollamaName: `${name}:latest`,
    });
    const all = await repository.findAllForClassification();
    const times = all.map((row) => row.createdAt.getTime());
    expect(times).toEqual([...times].sort((left, right) => left - right));
  });

  it('creates, updates and deletes an admin entry', async () => {
    const name = token();
    const created = await repository.createAdminEntry({
      name,
      tag: 'latest',
      displayName: name,
      category: ModelCategory.GENERAL,
      runtime: RuntimeType.OLLAMA,
    });

    expect(created).toMatchObject({ capabilities: [], isRecommended: false, sizeBytes: null });
    expect((await repository.updateById(created.id, { displayName: 'New' })).displayName).toBe(
      'New',
    );
    expect((await repository.deleteById(created.id))?.id).toBe(created.id);
    expect(await repository.deleteById(created.id)).toBeNull();
    await expect(repository.updateById(created.id, { displayName: 'x' })).rejects.toThrow(
      'ModelCatalogEntry',
    );
  });

  it('imports a candidate with its entry, or neither', async () => {
    const source = await prisma.orm.public.DiscoverySource.create({
      name: token(),
      type: 'MANUAL',
      baseUrl: 'http://source.test',
    });
    const run = await prisma.orm.public.ModelDiscoveryRun.create({ sourceId: source.id });
    const name = token();
    const candidate = await prisma.orm.public.ModelDiscoveryCandidate.create({
      runId: run.id,
      name,
      tag: 'latest',
      displayName: name,
      ollamaName: name,
      suggestedCategory: ModelCategory.GENERAL,
    });
    const data = (tag: string): Parameters<ModelCatalogRepository['createAdminEntry']>[0] => ({
      name,
      tag,
      displayName: name,
      category: ModelCategory.GENERAL,
      runtime: RuntimeType.OLLAMA,
    });

    const imported = await repository.createAdminEntryAndMarkImported(data('latest'), candidate.id);
    expect(imported.candidate).toMatchObject({
      status: CandidateStatus.IMPORTED,
      importedEntryId: imported.entry.id,
    });

    await expect(repository.createAdminEntryAndMarkImported(data('7b'), 'missing')).rejects.toThrow(
      'ModelDiscoveryCandidate',
    );
    expect(await repository.findByNameTagRuntime(name, '7b', RuntimeType.OLLAMA)).toBeNull();
  });
});
