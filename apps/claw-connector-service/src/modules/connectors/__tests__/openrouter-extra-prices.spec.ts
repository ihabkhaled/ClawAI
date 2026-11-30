import { getConnectorPreset } from '@claw/shared-utilities';
import { ConnectorModelsResponseFormat, type ConnectorPreset } from '@claw/shared-types';
import {
  parsePresetModelList,
  toNormalizedPresetModel,
} from '../utilities/preset-model-list.utility';
import { publishedSnapshotPrices } from '../utilities/snapshot-price.utility';

// OpenRouter publishes more than prompt and completion: audio input, cached audio, image OUTPUT
// and a long-prompt tier. The sync used to drop all four, so audio billed at the text rate, an
// image model could not be priced at all and a long prompt billed at the short-prompt rate.
// Bodies below are copied from https://openrouter.ai/api/v1/models, read 2026-11-30.

const preset = getConnectorPreset('OPENROUTER') as ConnectorPreset;

const decimal = (value: string): { toFixed(digits: number): string } => ({
  toFixed: (digits: number) => Number(value).toFixed(digits),
});

const parse = (pricing: Record<string, unknown>, id = 'google/gemini-3.1-pro-preview') => {
  const [entry] = parsePresetModelList(ConnectorModelsResponseFormat.OPENAI_LIST, {
    data: [{ id, pricing }],
  });
  if (entry === undefined) throw new Error('entry not parsed');
  return { entry, model: toNormalizedPresetModel(entry, preset) };
};

const PRO = {
  prompt: '0.000002',
  completion: '0.000012',
  image: '0.000002',
  audio: '0.000002',
  input_audio_cache: '0.0000002',
  input_cache_read: '0.0000002',
  overrides: [
    {
      min_prompt_tokens: 200000,
      prompt: '0.000004',
      completion: '0.000018',
      audio: '0.000004',
      input_audio_cache: '0.0000004',
      input_cache_read: '0.0000004',
    },
  ],
};

describe('OpenRouter audio, cached-audio, image-output and long-prompt prices', () => {
  it('parses all of them as integer micro-USD per million tokens', () => {
    const { entry } = parse(
      {
        prompt: '0.0000005',
        completion: '0.000003',
        audio: '0.000001',
        input_audio_cache: '0.0000001',
        image_output: '0.00006',
      },
      'google/gemini-3.1-flash-image',
    );
    expect(entry).toMatchObject({
      audioInputCostPerMTokMicroUsd: 1_000_000,
      cachedAudioInputCostPerMTokMicroUsd: 100_000,
      imageOutputCostPerMTokMicroUsd: 60_000_000,
    });
  });

  it('parses the first long-prompt tier of the overrides', () => {
    expect(parse(PRO).entry.longContextPrices).toEqual({
      thresholdTokens: 200_000,
      inputCostPerMTokMicroUsd: 4_000_000,
      cachedInputCostPerMTokMicroUsd: 400_000,
      outputCostPerMTokMicroUsd: 18_000_000,
    });
  });

  it('takes the lowest threshold when two levels are listed, never the dearer upper one', () => {
    const { entry } = parse({
      prompt: '0.00000003',
      completion: '0.00000013',
      overrides: [
        { min_prompt_tokens: 256000, prompt: '0.0000002', completion: '0.0000008' },
        { min_prompt_tokens: 32000, prompt: '0.0000001', completion: '0.0000004' },
      ],
    });
    expect(entry.longContextPrices).toMatchObject({
      thresholdTokens: 32_000,
      inputCostPerMTokMicroUsd: 100_000,
    });
  });

  it('ignores a time-of-day override and a malformed one, keeping the model and its price', () => {
    const { entry } = parse({
      prompt: '0.00000015',
      completion: '0.0000006',
      overrides: [{ utc_start: 100, utc_end: 400, prompt: '0.0000003', completion: '0.0000012' }],
    });
    expect(entry.longContextPrices).toBeUndefined();
    const broken = parse({ prompt: '0.000001', completion: '0.000002', overrides: 'nonsense' });
    expect(broken.entry.inputCostPerMTokMicroUsd).toBe(1_000_000);
    expect(broken.entry.longContextPrices).toBeUndefined();
  });

  it('leaves out a zero and an audio price that cannot be per token', () => {
    const zero = parse({
      prompt: '0.000001',
      completion: '0.000002',
      audio: '0',
      image_output: '0',
    });
    expect(zero.entry.audioInputCostPerMTokMicroUsd).toBeUndefined();
    expect(zero.entry.imageOutputCostPerMTokMicroUsd).toBeUndefined();
    // mistralai/voxtral-small: "audio": "0.0001" against "prompt": "0.0000001".
    const implausible = parse({ prompt: '0.0000001', completion: '0.0000003', audio: '0.0001' });
    expect(implausible.entry.audioInputCostPerMTokMicroUsd).toBeUndefined();
  });

  it('keeps them through the stored row and the routing snapshot', () => {
    const { model } = parse({ ...PRO, image_output: '0.00012', audio: '0.000003' });
    expect(model.usage).toMatchObject({
      audioInputUsdPerMillion: '3.000000',
      cachedAudioInputUsdPerMillion: '0.200000',
      imageOutputUsdPerMillion: '120.000000',
      longContextThresholdTokens: 200_000,
      longContextInputUsdPerMillion: '4.000000',
      longContextCachedInputUsdPerMillion: '0.400000',
      longContextOutputUsdPerMillion: '18.000000',
    });
    expect(
      publishedSnapshotPrices({
        inputUsdPerMillion: decimal('2'),
        outputUsdPerMillion: decimal('12'),
        cachedInputUsdPerMillion: null,
        audioInputUsdPerMillion: decimal('3'),
        cachedAudioInputUsdPerMillion: decimal('0.2'),
        imageOutputUsdPerMillion: decimal('120'),
        longContextThresholdTokens: 200_000,
        longContextInputUsdPerMillion: decimal('4'),
        longContextCachedInputUsdPerMillion: null,
        longContextOutputUsdPerMillion: decimal('18'),
      }),
    ).toEqual({
      inputCostPerMTokMicroUsd: 2_000_000,
      outputCostPerMTokMicroUsd: 12_000_000,
      audioInputCostPerMTokMicroUsd: 3_000_000,
      cachedAudioInputCostPerMTokMicroUsd: 200_000,
      imageOutputCostPerMTokMicroUsd: 120_000_000,
      longContextPrices: {
        thresholdTokens: 200_000,
        inputCostPerMTokMicroUsd: 4_000_000,
        outputCostPerMTokMicroUsd: 18_000_000,
      },
    });
  });

  it('publishes nothing new for a row that has none of them', () => {
    expect(
      publishedSnapshotPrices({
        inputUsdPerMillion: decimal('1'),
        outputUsdPerMillion: decimal('2'),
        cachedInputUsdPerMillion: null,
        audioInputUsdPerMillion: null,
        cachedAudioInputUsdPerMillion: null,
        imageOutputUsdPerMillion: null,
        longContextThresholdTokens: null,
        longContextInputUsdPerMillion: null,
        longContextCachedInputUsdPerMillion: null,
        longContextOutputUsdPerMillion: null,
      }),
    ).toEqual({ inputCostPerMTokMicroUsd: 1_000_000, outputCostPerMTokMicroUsd: 2_000_000 });
  });
});
