import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { ConnectorProvider } from '../../../../generated/prisma';
import type { NormalizedModel } from '../../types/connectors.types';
import { ConnectorModelsRepository } from '../connector-models.repository';

describe.skipIf(!specDatabaseUrl)('ConnectorModelsRepository on PostgreSQL', () => {
  let repository: ConnectorModelsRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new ConnectorModelsRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const connector = async (provider: ConnectorProvider, over: Record<string, unknown> = {}) =>
    (
      await prisma.orm.public.Connector.create({
        name: randomUUID(),
        provider,
        authType: 'API_KEY',
        ...over,
      })
    ).id;
  const definition = (over: Record<string, unknown> = {}) =>
    prisma.orm.public.ConnectorProviderDefinition.create({
      key: `K_${randomUUID()}`,
      displayName: 'Custom',
      adapterFamily: 'OPENAI_COMPATIBLE',
      ...over,
    });
  const listed = (
    modelKey: string,
    over: Partial<NormalizedModel> = {},
    capabilities: Partial<NormalizedModel['capabilities']> = {},
  ): NormalizedModel => ({
    modelKey,
    displayName: modelKey,
    lifecycle: 'ACTIVE',
    capabilities: {
      supportsStreaming: true,
      supportsTools: true,
      supportsVision: true,
      supportsAudio: false,
      supportsVideoInput: false,
      supportsStructuredOutput: false,
      maxContextTokens: 1000,
      maxOutputTokens: 500,
      ...capabilities,
    },
    ...over,
  });
  const byKey = async (connectorId: string) =>
    new Map((await repository.findByConnectorId(connectorId)).map((row) => [row.modelKey, row]));

  it('inserts a listing with exact prices, then updates the same row keeping what was not said', async () => {
    const id = await connector('ANTHROPIC');
    const usage = {
      tier: 'HIGH' as const,
      inputUsdPerMillion: 3.25,
      cachedInputUsdPerMillion: '0.300001',
      outputUsdPerMillion: 15,
      audioInputUsdPerMillion: '1.5',
      longContextThresholdTokens: 200_000,
      longContextOutputUsdPerMillion: '22.5',
    };
    expect(
      await repository.upsertMany(id, 'ANTHROPIC', [listed('m-b', { usage }), listed('m-a')]),
    ).toBe(2);
    const first = (await byKey(id)).get('m-b');
    expect(Number(String(first?.inputUsdPerMillion))).toBe(3.25);
    expect(String(first?.cachedInputUsdPerMillion)).toBe('0.300001');
    expect(first).toMatchObject({
      usageTier: 'HIGH',
      longContextThresholdTokens: 200_000,
      supportsVision: true,
      exposure: 'UNEXPOSED',
      kind: 'CHAT',
    });

    await repository.upsertMany(id, 'ANTHROPIC', [
      listed(
        'm-b',
        { displayName: 'z renamed' },
        { visionUnreported: true, supportsVision: false },
      ),
    ]);
    const second = (await byKey(id)).get('m-b');
    expect(second).toMatchObject({ id: first?.id, displayName: 'z renamed', supportsVision: true });
    expect(Number(String(second?.outputUsdPerMillion))).toBe(15);
    expect((await repository.findByConnectorId(id)).map((row) => row.modelKey)).toEqual([
      'm-a',
      'm-b',
    ]);
    expect(await repository.countByConnectorId(id)).toBe(2);
    expect(await repository.deleteByConnectorId(id)).toBe(2);
    expect(await repository.countByConnectorId(id)).toBe(0);
  });

  it('rolls the whole listing back when one model cannot be stored', async () => {
    const id = await connector('ANTHROPIC');

    await expect(
      repository.upsertMany(id, 'ANTHROPIC', [
        listed('ok'),
        listed('bad', { lifecycle: 'NOPE' as never }),
      ]),
    ).rejects.toThrow();
    expect(await repository.countByConnectorId(id)).toBe(0);
  });

  it('marks omitted models removed, keeps retired ones retired and priced media alive', async () => {
    const id = await connector('OPENAI');
    const media = 'chatgpt-image-latest';
    await repository.upsertMany(id, 'OPENAI', [
      listed('keep'),
      listed('gone'),
      listed('refused'),
      listed(media),
    ]);
    await repository.setExposure(id, ['keep', 'gone', 'refused'], true);
    await prisma.orm.public.ConnectorModel.where({
      connectorId: id,
      modelKey: 'refused',
    }).updateAndCount({ unavailableCount: 3 });

    const result = await repository.replaceMany(id, 'OPENAI', [
      listed('keep'),
      listed('refused'),
      listed('refused'),
    ]);

    expect(result).toEqual({ deleted: 1, upserted: 2 });
    const rows = await byKey(id);
    expect(rows.get('gone')).toMatchObject({ lifecycle: 'REMOVED', exposure: 'UNEXPOSED' });
    expect(rows.get('refused')).toMatchObject({ lifecycle: 'SUNSET', exposure: 'UNEXPOSED' });
    expect(rows.get('keep')).toMatchObject({ lifecycle: 'ACTIVE', exposure: 'EXPOSED' });
    expect(rows.get('keep')?.lastSeenAt).toBeInstanceOf(Date);
    expect(rows.get(media)?.lifecycle).toBe('ACTIVE');

    await prisma.orm.public.ConnectorModel.where({
      connectorId: id,
      modelKey: media,
    }).updateAndCount({ lifecycle: 'REMOVED', exposure: 'UNEXPOSED' });
    await repository.replaceMany(id, 'OPENAI', []);
    const after = await byKey(id);
    expect(after.get(media)).toMatchObject({ lifecycle: 'ACTIVE', exposure: 'EXPOSED' });
    expect(after.get('keep')?.lifecycle).toBe('REMOVED');
  });

  it('changes exposure and caching only for existing, listed models of the right provider', async () => {
    const anthropic = await connector('ANTHROPIC');
    const openai = await connector('OPENAI');
    await repository.upsertMany(anthropic, 'ANTHROPIC', [
      listed('one'),
      listed('dead', { lifecycle: 'REMOVED' }),
    ]);
    await repository.upsertMany(openai, 'OPENAI', [listed('one')]);
    const keys = ['one', 'dead', 'forged'];

    expect(await repository.setExposure(anthropic, keys, true)).toEqual({ updated: 1 });
    expect(await repository.findExposedKeys(anthropic, keys)).toEqual(['one']);
    expect(await repository.setPromptCaching(anthropic, keys, true)).toEqual({ updated: 1 });
    expect(await repository.setPromptCaching(openai, keys, true)).toEqual({ updated: 0 });
    expect((await byKey(anthropic)).get('one')?.promptCaching).toBe(true);
    expect(await repository.findKinds(anthropic, keys)).toEqual([
      { modelKey: 'one', kind: 'CHAT', kindReason: null },
    ]);
    expect(await repository.setExposure(anthropic, keys, false)).toEqual({ updated: 1 });
    expect(await repository.findExposedKeys(anthropic, keys)).toEqual([]);
  });

  it('serves the catalogs only from usable connectors, by exposure and kind', async () => {
    const active = await definition();
    const inactive = await definition({ isActive: false });
    const usable = await connector('CUSTOM_OPENAI_COMPATIBLE', { providerDefinitionId: active.id });
    const off = await connector('GEMINI', { isEnabled: false });
    const dormant = await connector('CUSTOM_OPENAI_COMPATIBLE', {
      providerDefinitionId: inactive.id,
    });
    const tag = randomUUID();
    const chat = `chat-${tag}`;
    const speech = `voice-tts-${tag}`;
    const hidden = `hidden-${tag}`;
    for (const id of [usable, off, dormant]) {
      await repository.upsertMany(id, 'CUSTOM_OPENAI_COMPATIBLE', [
        listed(chat),
        listed(speech),
        listed(hidden),
      ]);
      await repository.setExposure(id, [chat, speech], true);
    }
    const mine = (rows: { connectorId: string; modelKey: string }[]): string[] =>
      rows
        .filter((row) => [usable, off, dormant].includes(row.connectorId))
        .map((row) => row.modelKey)
        .sort();

    const snapshot = await repository.findAllForSnapshot();
    expect(mine(snapshot)).toEqual([chat, hidden, speech].sort());
    expect(snapshot.find((row) => row.connectorId === usable)?.connector).toMatchObject({
      isEnabled: true,
      providerDefinition: { key: active.key, adapterFamily: 'OPENAI_COMPATIBLE' },
    });
    expect(mine(await repository.findExposedForCatalog())).toEqual([chat]);
    expect(mine(await repository.findExposedForCatalog(true))).toEqual([chat, speech]);
    expect(mine(await repository.findExposedByKinds(['AUDIO']))).toEqual([speech]);

    const visible = await repository.findForVisibility(active.key, [chat]);
    expect(visible).toHaveLength(1);
    expect(visible[0]?.connector).toMatchObject({
      isEnabled: true,
      providerDefinition: { key: active.key, isActive: true },
    });
    expect(await repository.findForVisibility('CUSTOM_OPENAI_COMPATIBLE', [chat])).toHaveLength(3);

    const pairs = [
      { provider: active.key, model: chat },
      { provider: active.key, model: hidden },
      { provider: inactive.key, model: chat },
      { provider: 'GEMINI', model: chat },
    ];
    expect(await repository.findExposedPairs(pairs)).toEqual([
      { provider: active.key, model: chat },
    ]);
    expect(await repository.findExposedPairs([])).toEqual([]);
  });

  it('lowers a learned output cap but never raises it', async () => {
    const id = await connector('GEMINI');
    const key = `cap-${randomUUID()}`;
    await repository.upsertMany(id, 'GEMINI', [listed(key)]);

    expect(await repository.lowerLearnedMaxOutputTokens('GEMINI', [key], 4000)).toBe(1);
    expect(await repository.lowerLearnedMaxOutputTokens('GEMINI', [key], 8000)).toBe(0);
    expect(await repository.lowerLearnedMaxOutputTokens('GEMINI', [key], 2000)).toBe(1);
    expect((await byKey(id)).get(key)?.learnedMaxOutputTokens).toBe(2000);
  });

  it('retires a model after three recent reports, forgetting old ones', async () => {
    const id = await connector('GEMINI');
    const key = `missing-${randomUUID()}`;
    await repository.upsertMany(id, 'GEMINI', [listed(key)]);
    await prisma.orm.public.ConnectorModel.where({ connectorId: id }).updateAndCount({
      unavailableCount: 2,
      unavailableAt: new Date('2000-01-01T00:00:00.000Z'),
    });

    expect(await repository.recordUnavailable('GEMINI', [key])).toEqual({ counted: 1, retired: 0 });
    expect((await byKey(id)).get(key)?.unavailableCount).toBe(1);
    await repository.recordUnavailable('GEMINI', [key]);
    expect(await repository.recordUnavailable('GEMINI', [key])).toEqual({ counted: 1, retired: 1 });
    expect((await byKey(id)).get(key)).toMatchObject({
      lifecycle: 'SUNSET',
      exposure: 'UNEXPOSED',
      unavailableCount: 3,
    });
  });
});
