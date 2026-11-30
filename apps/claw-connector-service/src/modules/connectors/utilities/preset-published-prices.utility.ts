import { type OpenAICompatibleModelEntry } from '../dto/provider-model-list.dto';
import { MAX_AUDIO_PRICE_TO_INPUT_RATIO } from '../constants/audio-price.constants';
import { type ModelUsageMetadata } from '../types/connectors.types';
import {
  type PresetModelListEntry,
  type PublishedLongContextPrices,
} from '../types/provider-api.types';
import {
  microUsdToUsdPerMillionText,
  usdPerTokenToMicroUsdPerMTok,
} from './usd-per-token-price.utility';

/** An optional price: a zero reads as "not published", because routing refuses a free rate. */
function optionalPrice(raw: string | number | null | undefined): number | undefined {
  const micro = usdPerTokenToMicroUsdPerMTok(raw);
  return micro === null || micro <= 0 ? undefined : micro;
}

function audioPrice(
  raw: string | number | null | undefined,
  input: number | null,
): number | undefined {
  const micro = optionalPrice(raw);
  return micro === undefined || input === null || micro > input * MAX_AUDIO_PRICE_TO_INPUT_RATIO
    ? undefined
    : micro;
}

/**
 * The long-prompt tier: the override with the LOWEST token threshold. A listing with two levels
 * keeps the first, so a prompt is never billed above its published price.
 */
function longContextPrices(
  pricing: OpenAICompatibleModelEntry['pricing'],
): PublishedLongContextPrices | undefined {
  let first: PublishedLongContextPrices | undefined;
  for (const override of pricing?.overrides ?? []) {
    const threshold = override.min_prompt_tokens;
    if (threshold === null || threshold === undefined) {
      continue;
    }
    if (first !== undefined && threshold >= first.thresholdTokens) {
      continue;
    }
    const input = optionalPrice(override.prompt);
    const output = optionalPrice(override.completion);
    const cached = optionalPrice(override.input_cache_read);
    if (input === undefined || output === undefined) {
      continue;
    }
    first = {
      thresholdTokens: threshold,
      inputCostPerMTokMicroUsd: input,
      ...(cached === undefined ? {} : { cachedInputCostPerMTokMicroUsd: cached }),
      outputCostPerMTokMicroUsd: output,
    };
  }
  return first;
}

/** Every price one OpenAI-compatible list entry publishes, integer micro-USD per million tokens. */
export function publishedPrices(entry: OpenAICompatibleModelEntry): Partial<PresetModelListEntry> {
  const input = usdPerTokenToMicroUsdPerMTok(entry.pricing?.prompt);
  const output = usdPerTokenToMicroUsdPerMTok(entry.pricing?.completion);
  const cached = usdPerTokenToMicroUsdPerMTok(entry.pricing?.input_cache_read);
  const audio = audioPrice(entry.pricing?.audio, input);
  const cachedAudio = audioPrice(entry.pricing?.input_audio_cache, input);
  const imageOutput = optionalPrice(entry.pricing?.image_output);
  const tier = longContextPrices(entry.pricing);
  return {
    ...(input === null ? {} : { inputCostPerMTokMicroUsd: input }),
    ...(output === null ? {} : { outputCostPerMTokMicroUsd: output }),
    ...(cached === null ? {} : { cachedInputCostPerMTokMicroUsd: cached }),
    ...(audio === undefined ? {} : { audioInputCostPerMTokMicroUsd: audio }),
    ...(cachedAudio === undefined ? {} : { cachedAudioInputCostPerMTokMicroUsd: cachedAudio }),
    ...(imageOutput === undefined ? {} : { imageOutputCostPerMTokMicroUsd: imageOutput }),
    ...(tier === undefined ? {} : { longContextPrices: tier }),
  };
}

function priceText(micro: number | undefined): string | null {
  return micro === undefined ? null : microUsdToUsdPerMillionText(micro);
}

/** The price columns beyond input, cached input and output. Absent becomes null: not published. */
export function extraUsagePrices(
  entry: PresetModelListEntry,
): Omit<
  ModelUsageMetadata,
  'tier' | 'inputUsdPerMillion' | 'outputUsdPerMillion' | 'cachedInputUsdPerMillion'
> {
  const tier = entry.longContextPrices;
  return {
    audioInputUsdPerMillion: priceText(entry.audioInputCostPerMTokMicroUsd),
    cachedAudioInputUsdPerMillion: priceText(entry.cachedAudioInputCostPerMTokMicroUsd),
    imageOutputUsdPerMillion: priceText(entry.imageOutputCostPerMTokMicroUsd),
    longContextThresholdTokens: tier?.thresholdTokens ?? null,
    longContextInputUsdPerMillion: priceText(tier?.inputCostPerMTokMicroUsd),
    longContextCachedInputUsdPerMillion: priceText(tier?.cachedInputCostPerMTokMicroUsd),
    longContextOutputUsdPerMillion: priceText(tier?.outputCostPerMTokMicroUsd),
  };
}
