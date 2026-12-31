import { getConnectorPreset } from '@claw/shared-utilities';
import { ConnectorModelsResponseFormat, type ConnectorPreset } from '@claw/shared-types';
import { type PresetModelListEntry } from '../../types/provider-api.types';
import {
  isPresetChatModel,
  parsePresetModelList,
  presetModelSupportsTools,
  presetModelSupportsVision,
  staticPresetModels,
  toNormalizedPresetModel,
} from '../preset-model-list.utility';

describe('listed reasoning efforts (ADR-358)', () => {
  it.each([
    ['optional', { supported_efforts: ['high', 'low'] }, ['none', 'high', 'low']],
    ['every level', { supported_efforts: null }, ['none', 'low', 'medium', 'high']],
    ['already naming none', { supported_efforts: ['low', 'none'] }, ['none', 'low']],
    ['mandatory', { supported_efforts: ['high', 'low'], mandatory: true }, ['high', 'low']],
  ])('reads a model whose reasoning is %s', (_name, reasoning, expected) => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [{ id: 'vendor/model', reasoning }],
    });
    expect(parsed?.effortValues).toEqual(expected);
  });

  it('gives no level to a model that lists no reasoning', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [{ id: 'vendor/model' }],
    });
    expect(parsed?.effortValues).toBeUndefined();
  });
});

describe('catalog output ceiling (ADR-125)', () => {
  it('reads OpenRouter top_provider.max_completion_tokens', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [
        {
          id: 'z-ai/glm-5.3',
          context_length: 1_310_720,
          top_provider: { context_length: 1_310_720, max_completion_tokens: 131_072 },
        },
      ],
    });
    expect(parsed?.maxOutputTokens).toBe(131_072);
    const normalized = toNormalizedPresetModel(
      parsed ?? entry({}),
      getConnectorPreset('OPENROUTER') as ConnectorPreset,
    );
    expect(normalized.capabilities.maxOutputTokens).toBe(131_072);
  });

  it('reads Groq max_completion_tokens', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [{ id: 'qwen/qwen3.8-27b', context_window: 131_072, max_completion_tokens: 16_384 }],
    });
    expect(parsed?.maxOutputTokens).toBe(16_384);
  });

  it('a null top_provider limit stays unknown', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [{ id: 'm', top_provider: { max_completion_tokens: null } }],
    });
    expect(parsed?.maxOutputTokens).toBeUndefined();
    const normalized = toNormalizedPresetModel(
      parsed ?? entry({}),
      getConnectorPreset('OPENROUTER') as ConnectorPreset,
    );
    expect(normalized.capabilities).not.toHaveProperty('maxOutputTokens');
  });
});

function preset(provider: string): ConnectorPreset {
  const found = getConnectorPreset(provider);
  if (found === undefined) {
    throw new Error(`no preset ${provider}`);
  }
  return found;
}

function entry(overrides: Partial<PresetModelListEntry>): PresetModelListEntry {
  return {
    id: 'model',
    tags: [],
    inputModalities: [],
    outputModalities: [],
    supportedParameters: [],
    ...overrides,
  };
}

describe('parsePresetModelList', () => {
  it('reads DeepInfra metadata tags and window', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [
        {
          id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
          metadata: { context_length: 131_072, tags: ['chat'] },
        },
      ],
    });

    expect(parsed?.tags).toEqual(['chat']);
    expect(parsed?.contextWindow).toBe(131_072);
  });

  it('reads Vercel type, tags and modalities', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [
        {
          id: 'alibaba/qwen-3-14b',
          name: 'Qwen3-14B',
          type: 'language',
          context_window: 40_960,
          tags: ['reasoning', 'tool-use'],
          modalities: { input: ['text'], output: ['text'] },
        },
      ],
    });

    expect(parsed).toMatchObject({
      name: 'Qwen3-14B',
      type: 'language',
      contextWindow: 40_960,
      inputModalities: ['text'],
    });
  });

  it('reads Mistral max_context_length and vLLM max_model_len as the window', () => {
    const parsed = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [
        { id: 'mistral-large-latest', max_context_length: 131_072 },
        { id: 'meta/llama-3.3-70b-instruct', max_model_len: 65_536 },
      ],
    });

    expect(parsed.map((item) => item.contextWindow)).toEqual([131_072, 65_536]);
    expect(
      toNormalizedPresetModel(
        parsed[0] as PresetModelListEntry,
        getConnectorPreset('MISTRAL') as ConnectorPreset,
      ).capabilities.maxContextTokens,
    ).toBe(131_072);
  });

  it('reads the Cloudflare context_window property and ignores a malformed one', () => {
    const parsed = parsePresetModelList(ConnectorModelsResponseFormat.CLOUDFLARE_SEARCH, {
      result: [
        {
          name: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          task: { name: 'Text Generation' },
          properties: [
            { property_id: 'beta', value: 'false' },
            { property_id: 'context_window', value: '24000' },
          ],
        },
        {
          name: '@cf/x/odd',
          task: { name: 'Text Generation' },
          properties: [{ property_id: 'context_window', value: 'lots' }],
        },
        { name: '@cf/x/bad-properties', properties: 'nope' },
      ],
    });

    expect(parsed.map((item) => [item.id, item.contextWindow])).toEqual([
      ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 24_000],
      ['@cf/x/odd', undefined],
      ['@cf/x/bad-properties', undefined],
    ]);
  });

  it('treats nullable provider fields as absent', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [{ id: 'x', name: null, context_length: null, metadata: null }],
    });

    expect(parsed?.name).toBeUndefined();
    expect(parsed?.contextWindow).toBeUndefined();
  });

  it.each([
    [ConnectorModelsResponseFormat.OPENAI_LIST, []],
    [ConnectorModelsResponseFormat.BARE_ARRAY, { data: [] }],
    [ConnectorModelsResponseFormat.COHERE_MODELS, { data: [] }],
    [ConnectorModelsResponseFormat.CLOUDFLARE_SEARCH, null],
  ])('refuses a %s body with the wrong envelope', (format, body) => {
    expect(() => parsePresetModelList(format, body)).toThrow('unexpected shape');
  });

  it('skips malformed Cohere and Cloudflare entries', () => {
    expect(
      parsePresetModelList(ConnectorModelsResponseFormat.COHERE_MODELS, { models: [{}, 3] }),
    ).toEqual([]);
    expect(
      parsePresetModelList(ConnectorModelsResponseFormat.CLOUDFLARE_SEARCH, { result: [{}] }),
    ).toEqual([]);
  });
});

describe('isPresetChatModel', () => {
  it.each([
    ['an inactive model', entry({ active: false })],
    ['a model that cannot chat', entry({ completionChat: false })],
    ['an image-output model', entry({ outputModalities: ['image'] })],
    ['an embedding type', entry({ type: 'embedding' })],
    ['DeepInfra embed tags', entry({ tags: ['embed'] })],
    ['a non-chat Cohere model', entry({ endpoints: ['embed'] })],
    ['a non-text Cloudflare task', entry({ taskName: 'Text-to-Image' })],
    ['a speech id', entry({ id: 'whisper-large-v3-turbo' })],
    // Live incident 2026-09-24: Groq's /models reports no type/tags for this
    // TTS model, and it sailed through AUTO/manual selection and failed.
    ['a Groq TTS id with no type/tags', entry({ id: 'canopylabs/orpheus-v1-english' })],
    ['a Groq Arabic TTS id with no type/tags', entry({ id: 'canopylabs/orpheus-arabic-saudi' })],
  ])('rejects %s', (_label, candidate) => {
    expect(isPresetChatModel(candidate)).toBe(false);
  });

  it.each([
    ['a bare id', entry({ id: 'llama-3.3-70b' })],
    ['a language type with feature tags', entry({ type: 'language', tags: ['reasoning'] })],
    ['DeepInfra vlm tags', entry({ tags: ['vlm', 'vision'] })],
    ['a Cloudflare text-generation task', entry({ taskName: 'Text Generation' })],
    // Real, current Groq chat ids (console.groq.com/docs/models, checked
    // 2026-09-24) must keep working after the orpheus/canopylabs denylist add.
    ['a Groq chat id', entry({ id: 'openai/gpt-oss-120b' })],
    ['a Groq preview chat id', entry({ id: 'qwen/qwen3.8-27b' })],
  ])('accepts %s', (_label, candidate) => {
    expect(isPresetChatModel(candidate)).toBe(true);
  });
});

describe('presetModelSupportsVision', () => {
  it('trusts provider reports', () => {
    expect(presetModelSupportsVision(entry({ vision: true }), preset('GROQ'))).toBe(true);
    expect(presetModelSupportsVision(entry({ tags: ['vlm'] }), preset('DEEPINFRA'))).toBe(true);
  });

  it('falls back to the narrow per-preset id pattern', () => {
    expect(presetModelSupportsVision(entry({ id: 'qwen-vl-max' }), preset('QWEN'))).toBe(true);
    expect(presetModelSupportsVision(entry({ id: 'qwen-max' }), preset('QWEN'))).toBe(false);
    expect(
      presetModelSupportsVision(entry({ id: 'moonshot-v1-8k-vision-preview' }), preset('MOONSHOT')),
    ).toBe(true);
    expect(presetModelSupportsVision(entry({ id: 'vision-thing' }), preset('GROQ'))).toBe(false);
  });
});

describe('presetModelSupportsTools', () => {
  it('needs a provider report — no report means unknown, recorded as false', () => {
    expect(presetModelSupportsTools(entry({}), preset('GROQ'))).toBe(false);
    expect(presetModelSupportsTools(entry({ functionCalling: true }), preset('MISTRAL'))).toBe(
      true,
    );
    expect(
      presetModelSupportsTools(entry({ tags: ['tool-use'] }), preset('VERCEL_AI_GATEWAY')),
    ).toBe(true);
  });

  it('never claims tools for a preset without native tool support', () => {
    expect(presetModelSupportsTools(entry({ functionCalling: true }), preset('PERPLEXITY'))).toBe(
      false,
    );
  });
});

describe('staticPresetModels', () => {
  it('formats documented ids as display names', () => {
    const models = staticPresetModels(preset('PERPLEXITY'));

    expect(models[1]).toMatchObject({ modelKey: 'sonar-pro', displayName: 'Sonar Pro' });
  });
});

describe('OpenRouter published prices', () => {
  const body = {
    data: [
      {
        id: 'a/priced',
        pricing: { prompt: '0.000003', completion: '0.000015', input_cache_read: '3e-7' },
      },
      { id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } },
      { id: 'a/empty', pricing: { prompt: '', completion: '' } },
    ],
  };

  it('converts per-token strings to integer micro-USD per million', () => {
    const [priced] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, body);
    expect(priced?.inputCostPerMTokMicroUsd).toBe(3_000_000);
    expect(priced?.outputCostPerMTokMicroUsd).toBe(15_000_000);
    expect(priced?.cachedInputCostPerMTokMicroUsd).toBe(300_000);
  });

  it('treats -1 and empty as no price', () => {
    const [, auto, empty] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, body);
    expect(auto?.inputCostPerMTokMicroUsd).toBeUndefined();
    expect(empty?.outputCostPerMTokMicroUsd).toBeUndefined();
  });
});

describe('priced entries become model usage', () => {
  const openRouter = getConnectorPreset('openrouter');

  it('stores decimal text, never a float', () => {
    if (!openRouter) throw new Error('openrouter preset missing');
    const model = toNormalizedPresetModel(
      {
        id: 'a/priced',
        tags: [],
        inputModalities: [],
        outputModalities: [],
        supportedParameters: [],
        inputCostPerMTokMicroUsd: 3_000_000,
        outputCostPerMTokMicroUsd: 15_000_000,
      },
      openRouter,
    );
    expect(model.usage?.inputUsdPerMillion).toBe('3.000000');
    expect(model.usage?.outputUsdPerMillion).toBe('15.000000');
    expect(model.usage?.cachedInputUsdPerMillion).toBeNull();
  });

  it('has no usage when only one side is published', () => {
    if (!openRouter) throw new Error('openrouter preset missing');
    const model = toNormalizedPresetModel(
      {
        id: 'a/half',
        tags: [],
        inputModalities: [],
        outputModalities: [],
        supportedParameters: [],
        inputCostPerMTokMicroUsd: 1,
      },
      openRouter,
    );
    expect(model.usage).toBeUndefined();
  });
});
