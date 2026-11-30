import { isMediaOutputModel } from '@claw/shared-utilities';
import {
  CostClass,
  CostConfidence,
  ModelCostSource,
  type ModelCostVersion,
} from '../../../generated/prisma';
import { costClassForRates } from './aggregator-cost-seed.utility';
import {
  SYNCED_PRICE_MAX_CHANGE_FACTOR,
  SYNCED_PRICE_MAX_MICRO_USD_PER_MTOK,
} from '../constants/model-cost.constants';
import {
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

function hasUnitPrice(active: ModelCostVersion): boolean {
  return (
    active.imagePerUnitMicroUsd !== null ||
    active.audioPerUnitMicroUsd !== null ||
    active.videoPerUnitMicroUsd !== null ||
    active.ttsPerCharacterMicroUsd !== null
  );
}

function isImplausibleMove(previous: bigint | null, next: number): boolean {
  if (previous === null || previous <= 0n) {
    return false;
  }
  const incoming = BigInt(next);
  const factor = BigInt(SYNCED_PRICE_MAX_CHANGE_FACTOR);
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
  return isMediaOutputModel(modelKey.slice(modelKey.lastIndexOf('/') + 1));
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
 * may be replaced.
 */
export function buildSyncedPriceInput(
  prices: PublishedModelPrices,
  active: ModelCostVersion | null,
  billedFrom: ModelCostVersion | null = active,
): PublishModelCostInput | SyncedPriceRejection {
  const { inputPerMillionMicroUsd: input, outputPerMillionMicroUsd: output } = prices;
  if (!isUsablePrice(input) || !isUsablePrice(output)) {
    return { applied: false, reason: 'INVALID_PRICE' };
  }
  const cached = prices.cachedInputPerMillionMicroUsd;
  if (cached !== undefined && !isUsablePrice(cached)) {
    return { applied: false, reason: 'INVALID_PRICE' };
  }
  if (active !== null) {
    if (active.isAdminOverride || active.source === ModelCostSource.ADMIN_OVERRIDE) {
      return { applied: false, reason: 'ADMIN_OVERRIDE_ACTIVE' };
    }
    if (active.source === ModelCostSource.PROVIDER_REPORTED) {
      return { applied: false, reason: 'PROVIDER_REPORTED_ACTIVE' };
    }
  }
  if (isListedMediaModel(prices.modelKey) || (billedFrom !== null && hasUnitPrice(billedFrom))) {
    return { applied: false, reason: 'NOT_A_TOKEN_MODEL' };
  }
  if (
    active !== null &&
    (isImplausibleMove(active.inputPerMillionMicroUsd, input) ||
      isImplausibleMove(active.outputPerMillionMicroUsd, output))
  ) {
    return { applied: false, reason: 'IMPLAUSIBLE_CHANGE' };
  }
  return {
    provider: prices.provider,
    modelKey: prices.modelKey,
    currency: billedFrom?.currency ?? 'USD',
    inputPerMillionMicroUsd: BigInt(input),
    outputPerMillionMicroUsd: BigInt(output),
    cachedInputPerMillionMicroUsd:
      cached === undefined ? (billedFrom?.cachedInputPerMillionMicroUsd ?? null) : BigInt(cached),
    audioInputPerMillionMicroUsd: billedFrom?.audioInputPerMillionMicroUsd ?? null,
    cachedAudioInputPerMillionMicroUsd: billedFrom?.cachedAudioInputPerMillionMicroUsd ?? null,
    cacheWritePerMillionMicroUsd: billedFrom?.cacheWritePerMillionMicroUsd ?? null,
    reasoningPerMillionMicroUsd: billedFrom?.reasoningPerMillionMicroUsd ?? null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: billedFrom?.toolCallPerUnitMicroUsd ?? null,
    searchCallPerUnitMicroUsd: billedFrom?.searchCallPerUnitMicroUsd ?? null,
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
