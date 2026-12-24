import { classifyMediaOutputModel, isMediaOutputModel } from '@claw/shared-utilities';
import {
  CostClass,
  CostConfidence,
  ModelCostSource,
  type ModelCostVersion,
} from '../../../generated/prisma';
import { costClassForRates } from './aggregator-cost-seed.utility';
import { SYNCED_PRICE_MAX_MICRO_USD_PER_MTOK } from '../constants/model-cost.constants';
import {
  type ModelCostLongContextInput,
  type PublishedModelPrices,
  type PublishModelCostInput,
  type SyncedPriceRejection,
} from '../types/model-cost.types';

function isUsablePrice(value: number | undefined): value is number {
  return (
    value !== undefined &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= SYNCED_PRICE_MAX_MICRO_USD_PER_MTOK
  );
}

function isTokenCount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

// Absent is fine (the stored rate is kept); a published rate must be usable.
function optionalPricesAreUsable(prices: PublishedModelPrices): boolean {
  const tier = prices.longContext;
  if (tier !== undefined && !isTokenCount(tier.thresholdTokens)) {
    return false;
  }
  return [
    prices.cachedInputPerMillionMicroUsd,
    prices.audioInputPerMillionMicroUsd,
    prices.cachedAudioInputPerMillionMicroUsd,
    prices.imageOutputPerMillionMicroUsd,
    tier?.inputPerMillionMicroUsd,
    tier?.cachedInputPerMillionMicroUsd,
    tier?.outputPerMillionMicroUsd,
  ].every((value) => value === undefined || isUsablePrice(value));
}

/** The listing's own rate, else the one in the row being replaced. */
function publishedOr(value: number | undefined, kept: bigint | null | undefined): bigint | null {
  return value === undefined ? (kept ?? null) : BigInt(value);
}

/** The listing's tier as a whole (a missing side is "not published"), else the stored tier. */
function syncedTier(
  prices: PublishedModelPrices,
  billedFrom: ModelCostVersion | null,
): ModelCostLongContextInput {
  const tier = prices.longContext;
  if (tier === undefined) {
    return {
      longContextThresholdTokens: billedFrom?.longContextThresholdTokens ?? null,
      longContextInputPerMillionMicroUsd: billedFrom?.longContextInputPerMillionMicroUsd ?? null,
      longContextCachedInputPerMillionMicroUsd:
        billedFrom?.longContextCachedInputPerMillionMicroUsd ?? null,
      longContextOutputPerMillionMicroUsd: billedFrom?.longContextOutputPerMillionMicroUsd ?? null,
    };
  }
  return {
    longContextThresholdTokens: BigInt(tier.thresholdTokens),
    longContextInputPerMillionMicroUsd: publishedOr(tier.inputPerMillionMicroUsd, null),
    longContextCachedInputPerMillionMicroUsd: publishedOr(tier.cachedInputPerMillionMicroUsd, null),
    longContextOutputPerMillionMicroUsd: publishedOr(tier.outputPerMillionMicroUsd, null),
  };
}

/**
 * The output rate a listed IMAGE model may be billed at: its published image output price, never
 * below the text rate, charged for all of its output. Undefined for every other media model and
 * for an image model whose listing publishes no image price: those stay unpriced, so refused.
 */
function listedImageOutputRate(prices: PublishedModelPrices, textRate: number): number | undefined {
  const image = prices.imageOutputPerMillionMicroUsd;
  const kind = classifyMediaOutputModel(bareModelId(prices.modelKey))?.kind;
  return image === undefined || kind !== 'IMAGE' ? undefined : Math.max(image, textRate);
}

function hasUnitPrice(active: ModelCostVersion): boolean {
  return (
    active.imagePerUnitMicroUsd !== null ||
    active.audioPerUnitMicroUsd !== null ||
    active.videoPerUnitMicroUsd !== null ||
    active.ttsPerCharacterMicroUsd !== null
  );
}

/**
 * A first price (no previous rate) is never checked. `maxChangeFactor` is the registry setting
 * `routing.syncedPriceMaxChangeFactor` (an integer from 2 to 20, read once per sync run): BigInt(factor)
 * throws on a fraction, and the setting can only be lowered from 20, so the guard only gets stricter (ADR-299).
 */
function isImplausibleMove(
  previous: bigint | null,
  next: number,
  maxChangeFactor: number,
): boolean {
  if (previous === null || previous <= 0n) {
    return false;
  }
  const incoming = BigInt(next);
  const factor = BigInt(maxChangeFactor);
  return incoming > previous * factor || incoming * factor < previous;
}

/**
 * A listing publishes one text token price per model. An image, video or audio
 * model bills its media output at another rate the list does not map to
 * `completion` (OpenRouter `google/gemini-3-pro-image`: $12 completion against
 * $120 per million image tokens), so that price would under-charge. The id is
 * read without its vendor prefix (`google/…`), which is what an aggregator adds.
 */
function isListedMediaModel(modelKey: string): boolean {
  return isMediaOutputModel(bareModelId(modelKey));
}

function bareModelId(modelKey: string): string {
  return modelKey.slice(modelKey.lastIndexOf('/') + 1);
}

/**
 * The class of a model's FIRST price, when no row exists to carry one over. It
 * is only ever raised above STANDARD (by the same bands the aggregator seed
 * uses): STANDARD for every first price handed a dear model to plans that stop
 * at STANDARD, and lowering a cheap one would give a plan a model it never had.
 */
function firstSyncedCostClass(input: number, output: number): CostClass {
  const byRate = costClassForRates(input, output);
  return byRate === CostClass.PREMIUM || byRate === CostClass.ULTRA ? byRate : CostClass.STANDARD;
}

/**
 * Turns provider-published token prices into a publishable rate set, or says
 * why not.
 *
 * Precedence ADMIN_OVERRIDE > PROVIDER_SYNC > SEED: an administrator pin and a
 * provider-reported cost are never replaced; a seeded list price is. Zero,
 * negative, non-integer and absurd prices are refused (a zero would make a
 * model free), as are per-unit (image/audio/video/tts) rows, which a token
 * price cannot describe. Columns the provider does not publish are carried over
 * from the row being replaced so a sync never erases a cache-write or reasoning
 * rate. `billedFrom` is that row: the active one, or the alias or dated-family
 * row a model with no row of its own is priced from. Only `active` decides who
 * may be replaced. `maxChangeFactor` is how far an existing rate may move (the
 * `routing.syncedPriceMaxChangeFactor` setting, passed in so this stays pure).
 */
export function buildSyncedPriceInput(
  prices: PublishedModelPrices,
  active: ModelCostVersion | null,
  maxChangeFactor: number,
  billedFrom: ModelCostVersion | null = active,
): PublishModelCostInput | SyncedPriceRejection {
  const { inputPerMillionMicroUsd: input, outputPerMillionMicroUsd: textOutput } = prices;
  if (!isUsablePrice(input) || !isUsablePrice(textOutput) || !optionalPricesAreUsable(prices)) {
    return { applied: false, reason: 'INVALID_PRICE' };
  }
  const isMedia = isListedMediaModel(prices.modelKey);
  const mediaOutput = isMedia ? listedImageOutputRate(prices, textOutput) : undefined;
  const output = mediaOutput ?? textOutput;
  if (active !== null) {
    if (active.isAdminOverride || active.source === ModelCostSource.ADMIN_OVERRIDE) {
      return { applied: false, reason: 'ADMIN_OVERRIDE_ACTIVE' };
    }
    if (active.source === ModelCostSource.PROVIDER_REPORTED) {
      return { applied: false, reason: 'PROVIDER_REPORTED_ACTIVE' };
    }
  }
  if ((isMedia && mediaOutput === undefined) || (billedFrom !== null && hasUnitPrice(billedFrom))) {
    return { applied: false, reason: 'NOT_A_TOKEN_MODEL' };
  }
  if (
    active !== null &&
    (isImplausibleMove(active.inputPerMillionMicroUsd, input, maxChangeFactor) ||
      isImplausibleMove(active.outputPerMillionMicroUsd, output, maxChangeFactor))
  ) {
    return { applied: false, reason: 'IMPLAUSIBLE_CHANGE' };
  }
  return {
    provider: prices.provider,
    modelKey: prices.modelKey,
    currency: billedFrom?.currency ?? 'USD',
    inputPerMillionMicroUsd: BigInt(input),
    outputPerMillionMicroUsd: BigInt(output),
    cachedInputPerMillionMicroUsd: publishedOr(
      prices.cachedInputPerMillionMicroUsd,
      billedFrom?.cachedInputPerMillionMicroUsd,
    ),
    audioInputPerMillionMicroUsd: publishedOr(
      prices.audioInputPerMillionMicroUsd,
      billedFrom?.audioInputPerMillionMicroUsd,
    ),
    cachedAudioInputPerMillionMicroUsd: publishedOr(
      prices.cachedAudioInputPerMillionMicroUsd,
      billedFrom?.cachedAudioInputPerMillionMicroUsd,
    ),
    ...syncedTier(prices, billedFrom),
    cacheWritePerMillionMicroUsd: billedFrom?.cacheWritePerMillionMicroUsd ?? null,
    reasoningPerMillionMicroUsd: billedFrom?.reasoningPerMillionMicroUsd ?? null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: billedFrom?.toolCallPerUnitMicroUsd ?? null,
    searchCallPerUnitMicroUsd: billedFrom?.searchCallPerUnitMicroUsd ?? null,
    codeRunPerUnitMicroUsd: billedFrom?.codeRunPerUnitMicroUsd ?? null,
    ttsPerCharacterMicroUsd: null,
    costClass: billedFrom?.costClass ?? firstSyncedCostClass(input, output),
    confidence: CostConfidence.EXACT,
    source: ModelCostSource.PROVIDER_SYNC,
    isAdminOverride: false,
    localComputeOwnership: null,
    createdByUserId: null,
    notes: 'Published by the provider model listing',
  };
}

export function isRejection(
  value: PublishModelCostInput | SyncedPriceRejection,
): value is SyncedPriceRejection {
  return 'applied' in value;
}
