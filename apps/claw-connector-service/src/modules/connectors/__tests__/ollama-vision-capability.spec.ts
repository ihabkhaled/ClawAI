import { type Mock, vi } from 'vitest';
import { OllamaAdapter } from '../managers/adapters/ollama.adapter';
import type { ConnectorConfig } from '../managers/provider-adapter.interface';
import { OLLAMA_SHOW_MAX_LOOKUPS_PER_SYNC } from '../constants/ollama.constants';
import { parseOllamaCapabilities } from '../utilities/ollama-capabilities.utility';
import { ConnectorModelsRepository } from '../repositories/connector-models.repository';
import type { NormalizedModel } from '../types/connectors.types';
import {
  OLLAMA_CLOUD_TAG_GEMMA4,
  OLLAMA_CLOUD_TAG_GPT_OSS,
  OLLAMA_LOCAL_SHOW_GEMMA3,
  OLLAMA_LOCAL_SHOW_QWEN3,
  OLLAMA_LOCAL_TAG_GEMMA3,
  OLLAMA_LOCAL_TAG_QWEN3,
} from './fixtures/ollama-real-shapes.fixture';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('../../../common/utilities/http.utility', () => ({
  httpGet: vi.fn(),
  httpGetText: vi.fn(),
  httpPost: vi.fn(),
}));

const { httpGet, httpGetText, httpPost } = (await vi.importMock(
  '../../../common/utilities/http.utility',
)) as { httpGet: Mock; httpGetText: Mock; httpPost: Mock };

const CLOUD: ConnectorConfig = {
  provider: 'OLLAMA',
  apiKey: 'cloud-connector-key',
  baseUrl: 'https://ollama.com/api',
} as ConnectorConfig;

const LOCAL: ConnectorConfig = {
  provider: 'OLLAMA',
  apiKey: '',
  baseUrl: 'http://ollama:11434/api',
} as ConnectorConfig;

function listed(entries: unknown[]): void {
  httpGet.mockResolvedValue({ ok: true, status: 200, data: { models: entries } });
}

function shown(bodies: Record<string, unknown>): void {
  httpPost.mockImplementation((options: { body: { model: string } }) => {
    const body = bodies[options.body.model];
    return Promise.resolve(
      body === undefined
        ? { ok: false, status: 404, data: { error: 'model not found' } }
        : { ok: true, status: 200, data: body },
    );
  });
}

function capabilitiesOf(models: NormalizedModel[], key: string): NormalizedModel['capabilities'] {
  const found = models.find((model) => model.modelKey === key);
  if (found === undefined) throw new Error(`model ${key} was not synced`);
  return found.capabilities;
}

describe('parseOllamaCapabilities', () => {
  it('reads the list a real body reports', () => {
    expect(parseOllamaCapabilities(OLLAMA_CLOUD_TAG_GEMMA4)).toEqual([
      'completion',
      'thinking',
      'tools',
      'vision',
    ]);
  });

  it.each([
    ['no field (local /api/tags)', OLLAMA_LOCAL_TAG_GEMMA3],
    ['an empty list', { capabilities: [] }],
    ['a non-list', { capabilities: 'vision' }],
    ['non-string members', { capabilities: [1, 2] }],
    ['an oversized list', { capabilities: Array.from({ length: 200 }, () => 'x') }],
    ['a non-object body', 'vision'],
    ['a retired-model error body', { error: 'model was retired' }],
  ])('reports nothing for %s', (_label, body) => {
    expect(parseOllamaCapabilities(body)).toBeUndefined();
  });
});

describe('OllamaAdapter vision capability', () => {
  let adapter: OllamaAdapter;

  beforeEach(() => {
    httpGet.mockReset();
    httpPost.mockReset();
    httpGetText.mockReset();
    httpGetText.mockResolvedValue({ ok: true, status: 200, data: '' });
    adapter = new OllamaAdapter();
  });

  it('records what ollama.com lists: gemma4 sees images, gpt-oss does not', async () => {
    listed([OLLAMA_CLOUD_TAG_GEMMA4, OLLAMA_CLOUD_TAG_GPT_OSS]);

    const models = await adapter.syncModels(CLOUD);

    expect(capabilitiesOf(models, 'gemma4:31b').supportsVision).toBe(true);
    expect(capabilitiesOf(models, 'gpt-oss:120b').supportsVision).toBe(false);
    expect(capabilitiesOf(models, 'gemma4:31b').visionUnreported).toBeUndefined();
    // Vision and window are known; a model listed as thinking is still asked for its effort levels.
    expect(httpPost).toHaveBeenCalledTimes(2);
  });

  it('asks /api/show when the list reports no capabilities (local Ollama 0.20)', async () => {
    listed([OLLAMA_LOCAL_TAG_GEMMA3, OLLAMA_LOCAL_TAG_QWEN3]);
    shown({ 'gemma3:27b': OLLAMA_LOCAL_SHOW_GEMMA3, 'qwen3:14b': OLLAMA_LOCAL_SHOW_QWEN3 });

    const models = await adapter.syncModels(LOCAL);

    expect(capabilitiesOf(models, 'gemma3:27b').supportsVision).toBe(true);
    expect(capabilitiesOf(models, 'qwen3:14b').supportsVision).toBe(false);
    expect(capabilitiesOf(models, 'gemma3:27b').maxContextTokens).toBe(131_072);
    expect(httpPost).toHaveBeenCalledTimes(2);
  });

  it('never decides from the name: a "vision" name without the capability stays blind', async () => {
    listed([
      { name: 'llava:7b', model: 'llava:7b', capabilities: ['completion'] },
      { name: 'plain-name:1b', model: 'plain-name:1b', capabilities: ['completion', 'vision'] },
    ]);
    shown({});

    const models = await adapter.syncModels(CLOUD);

    expect(capabilitiesOf(models, 'llava:7b').supportsVision).toBe(false);
    expect(capabilitiesOf(models, 'plain-name:1b').supportsVision).toBe(true);
  });

  it('marks the answer unreported when neither the list nor /api/show says anything', async () => {
    listed([
      { name: 'llama3.2-vision:11b', model: 'llama3.2-vision:11b' },
      { name: 'old-server', model: 'old-server' },
    ]);
    // One lookup fails, the other is an old server: model_info and no capabilities.
    shown({ 'old-server': { model_info: { 'general.architecture': 'llama' } } });

    const models = await adapter.syncModels(LOCAL);

    for (const key of ['llama3.2-vision:11b', 'old-server']) {
      expect(capabilitiesOf(models, key)).toMatchObject({
        supportsVision: false,
        visionUnreported: true,
      });
    }
  });

  it('serves a second sync from the cache, capabilities included', async () => {
    listed([OLLAMA_LOCAL_TAG_GEMMA3]);
    shown({ 'gemma3:27b': OLLAMA_LOCAL_SHOW_GEMMA3 });

    await adapter.syncModels(LOCAL);
    const second = await adapter.syncModels(LOCAL);

    expect(httpPost).toHaveBeenCalledTimes(1);
    expect(capabilitiesOf(second, 'gemma3:27b').supportsVision).toBe(true);
  });

  it('stays inside the per-sync lookup cap', async () => {
    listed(
      Array.from({ length: OLLAMA_SHOW_MAX_LOOKUPS_PER_SYNC + 15 }, (_, index) => ({
        name: `local-${String(index)}`,
        model: `local-${String(index)}`,
      })),
    );
    httpPost.mockResolvedValue({ ok: true, status: 200, data: OLLAMA_LOCAL_SHOW_GEMMA3 });

    const models = await adapter.syncModels(LOCAL);

    expect(httpPost).toHaveBeenCalledTimes(OLLAMA_SHOW_MAX_LOOKUPS_PER_SYNC);
    expect(models.filter((model) => model.capabilities.visionUnreported === true)).toHaveLength(15);
  });
});

describe('ConnectorModelsRepository: an unreported vision answer', () => {
  function model(overrides: Partial<NormalizedModel['capabilities']>): NormalizedModel {
    return {
      modelKey: 'gemma4:31b',
      displayName: 'gemma4:31b',
      lifecycle: 'ACTIVE',
      capabilities: {
        supportsStreaming: true,
        supportsTools: false,
        supportsVision: false,
        supportsAudio: false,
        supportsVideoInput: false,
        supportsStructuredOutput: false,
        ...overrides,
      },
    };
  }

  function repository(): { repo: ConnectorModelsRepository; upsert: Mock } {
    const upsert = vi.fn().mockReturnValue({});
    const prisma = {
      connectorModel: {
        upsert,
        updateMany: vi.fn().mockReturnValue({}),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    return { repo: new ConnectorModelsRepository(prismaDouble(prisma)), upsert };
  }

  type UpsertArgs = { update: Record<string, unknown>; create: Record<string, unknown> };

  it.each(['replaceMany', 'upsertMany'] as const)(
    '%s keeps the stored value on update and creates the row as blind',
    async (method) => {
      const { repo, upsert } = repository();

      await repo[method]('connector-1', 'OLLAMA', [model({ visionUnreported: true })]);

      const args = upsert.mock.calls[0]?.[0] as UpsertArgs;
      expect(args.update).not.toHaveProperty('supportsVision');
      expect(args.create['supportsVision']).toBe(false);
    },
  );

  it.each(['replaceMany', 'upsertMany'] as const)(
    '%s writes a reported answer on update and create',
    async (method) => {
      const { repo, upsert } = repository();

      await repo[method]('connector-1', 'OLLAMA', [model({ supportsVision: true })]);

      const args = upsert.mock.calls[0]?.[0] as UpsertArgs;
      expect(args.update['supportsVision']).toBe(true);
      expect(args.create['supportsVision']).toBe(true);
    },
  );
});
