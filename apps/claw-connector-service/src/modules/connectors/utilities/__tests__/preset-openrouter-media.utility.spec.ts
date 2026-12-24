import { getConnectorPreset, isPricedMediaModel } from '@claw/shared-utilities';
import { ConnectorModelsResponseFormat, type ConnectorPreset } from '@claw/shared-types';
import { type PresetModelListEntry } from '../../types/provider-api.types';
import { newMediaModelExposure } from '../adapter-kind-fields.utility';
import { presetMediaKind } from '../preset-media-kind.utility';
import {
  isPresetChatModel,
  parsePresetModelList,
  toNormalizedPresetMediaModel,
} from '../preset-model-list.utility';

// Entry shapes as openrouter.ai/api/v1/models?output_modalities=all listed them on 2026-12-24.
function listed(id: string, output: string, pricing: Record<string, string>): PresetModelListEntry {
  const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
    data: [
      {
        id,
        context_length: 0,
        pricing,
        architecture: { input_modalities: ['text'], output_modalities: [output] },
      },
    ],
  });
  if (parsed === undefined) {
    throw new Error(`entry ${id} did not parse`);
  }
  return parsed;
}

const PRESET = getConnectorPreset('OPENROUTER') as ConnectorPreset;

describe('OpenRouter media lists', () => {
  it.each([
    ['resembleai/chatterbox-turbo', 'speech', 'AUDIO'],
    ['inworld/inworld-stt-1.5', 'transcription', 'TRANSCRIPTION'],
    ['subquadratic/subq-snap-1.3', 'decisions', 'DECISION'],
    ['bytedance-seed/seedream-5-5', 'image', 'IMAGE'],
    ['black-forest-labs/flux-video-upscale', 'video', 'VIDEO'],
  ])('keeps %s (%s) as %s, never chat', (id, output, kind) => {
    const entry = listed(id, output, { prompt: '0.000001', completion: '0' });
    expect(isPresetChatModel(entry)).toBe(false);
    expect(presetMediaKind(entry)).toBe(kind);
  });

  it.each([
    ['vendor/multi-image-encoder', 'embeddings'],
    ['vendor/image-ranker', 'rerank'],
  ])('drops %s (%s) whatever its name says', (id, output) => {
    expect(presetMediaKind(listed(id, output, { prompt: '0.0000001' }))).toBeNull();
  });

  it.each([
    ['speech, per character', 'x/tts', 'speech', { prompt: '0.000015', completion: '0' }, 'AUDIO'],
    [
      'per second',
      'x/stt',
      'transcription',
      { prompt: '0.0000277778', completion: '0' },
      'TRANSCRIPTION',
    ],
    ['per image', 'x/pic', 'image', { prompt: '0', completion: '0', image: '0.008' }, 'IMAGE'],
    ['per video token', 'x/clip', 'video', { prompt: '0', completion: '0' }, 'VIDEO'],
  ] as const)('stores no token price for a %s price', (_label, id, output, pricing, kind) => {
    const row = toNormalizedPresetMediaModel(listed(id, output, { ...pricing }), PRESET, kind);
    expect(row.usage).toBeUndefined();
  });

  it('keeps the per-token price of a decision model, and none when it is per request', () => {
    const priced = listed('x/sage', 'decisions', { prompt: '0.0000001', completion: '0.000001' });
    expect(toNormalizedPresetMediaModel(priced, PRESET, 'DECISION').usage).toMatchObject({
      inputUsdPerMillion: '0.100000',
      outputUsdPerMillion: '1.000000',
    });
    const perRequest = listed('x/fast', 'decisions', { prompt: '0', completion: '0' });
    expect(toNormalizedPresetMediaModel(perRequest, PRESET, 'DECISION').usage).toBeUndefined();
  });

  it('keeps the token prices of an image model that also answers in text', () => {
    const [parsed] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
      data: [
        {
          id: 'google/gemini-3-pro-image',
          pricing: { prompt: '0.000002', completion: '0.000012', image_output: '0.00012' },
          architecture: { output_modalities: ['image', 'text'] },
        },
      ],
    });
    const row = toNormalizedPresetMediaModel(parsed as PresetModelListEntry, PRESET, 'IMAGE');
    expect(row.usage).toMatchObject({ imageOutputUsdPerMillion: '120.000000' });
  });

  it('never exposes a new OpenRouter media model by itself', () => {
    for (const id of ['google/veo-3.1-generate', 'openai/gpt-image-1', 'google/lyria-4']) {
      expect(isPricedMediaModel('OPENROUTER', id)).toBe(false);
      expect(newMediaModelExposure('OPENROUTER', id)).toEqual({});
    }
  });
});
