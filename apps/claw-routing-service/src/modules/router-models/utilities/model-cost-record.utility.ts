import { type ModelCostRates } from '@claw/shared-types';
import { hasUsablePricing } from '@claw/shared-utilities';
import { CostClass, type ModelCostVersion } from '../../../generated/prisma';
import {
  COST_CLASSES_CHEAPEST_FIRST,
  PRISMA_TO_SHARED_COST_CLASS,
} from '../constants/model-cost.constants';
import { type AccessClassEdges, type DearClassEdges } from '../types/access-class.types';
import { type ModelCostRateInput, type ModelCostSnapshot } from '../types/model-cost.types';
import { costClassForRates } from './aggregator-cost-seed.utility';

/** The dearer of two classes; `other` undefined keeps `priced`. */
export function dearerCostClass(other: CostClass | undefined, priced: CostClass): CostClass {
  return other !== undefined &&
    COST_CLASSES_CHEAPEST_FIRST.indexOf(other) > COST_CLASSES_CHEAPEST_FIRST.indexOf(priced)
    ? other
    : priced;
}

/** A per-unit price is never below STANDARD: its cheap end says nothing about who may use it. */
function unitCostClass(rate: bigint, edges: DearClassEdges): CostClass {
  const value = Number(rate);
  if (value >= edges.ultraFrom) {
    return CostClass.ULTRA;
  }
  return value >= edges.premiumFrom ? CostClass.PREMIUM : CostClass.STANDARD;
}

/**
 * The plan-access class of a model's FIRST price, taken from the price itself: the dearest of its
 * token price and its per-unit prices (picture, video, audio second, spoken character), so a dear
 * media model is not left open to lower plans. A missing token rate alone says nothing, so it stays
 * STANDARD until an administrator picks.
 */
export function firstCostClass(rates: ModelCostRateInput, edges: AccessClassEdges): CostClass {
  const { inputPerMillionMicroUsd: input, outputPerMillionMicroUsd: output } = rates;
  const tokenClass =
    input === null || output === null
      ? undefined
      : costClassForRates(Number(input), Number(output), edges.tokens);
  const units: ReadonlyArray<readonly [bigint | null, DearClassEdges]> = [
    [rates.imagePerUnitMicroUsd, edges.image],
    [rates.videoPerUnitMicroUsd, edges.video],
    [rates.audioPerUnitMicroUsd, edges.audio],
    [rates.ttsPerCharacterMicroUsd, edges.speech],
  ];
  const unitClasses = units.flatMap(([rate, lines]) =>
    (rate ?? 0n) > 0n ? [unitCostClass(rate ?? 0n, lines)] : [],
  );
  if (unitClasses.length === 0) {
    return tokenClass ?? CostClass.STANDARD;
  }
  return unitClasses.reduce(
    (dearest, unit) => dearerCostClass(unit, dearest),
    tokenClass === undefined ? CostClass.STANDARD : dearerCostClass(tokenClass, CostClass.STANDARD),
  );
}

// Widens a validated per-million rate to the BigInt the column stores. Null
// stays null: "unknown" must never collapse into "zero", which would price the
// modality as free.
export function toBigInt(value: number | null): bigint | null {
  return value === null ? null : BigInt(value);
}

// `toBigInt` for a rate a request may leave out. "Not mentioned" has to survive
// the widening, or it cannot be told apart from "clear this rate".
export function toOptionalBigInt(value: number | null | undefined): bigint | null | undefined {
  return value === undefined ? undefined : toBigInt(value);
}

// The rates of the next version: what the writer said, and for every rate it did
// not mention, the one in the version being replaced. An explicit null stays
// null. A rate lost here is not "unknown" downstream: usage is then billed at
// the plain input or output rate, or not at all for a per-unit quantity.
export function carryOverRates(
  requested: Partial<ModelCostRateInput>,
  replaced: ModelCostVersion | null,
): ModelCostRateInput {
  const next = (
    value: bigint | null | undefined,
    kept: bigint | null | undefined,
  ): bigint | null => (value === undefined ? (kept ?? null) : value);
  return {
    inputPerMillionMicroUsd: next(
      requested.inputPerMillionMicroUsd,
      replaced?.inputPerMillionMicroUsd,
    ),
    outputPerMillionMicroUsd: next(
      requested.outputPerMillionMicroUsd,
      replaced?.outputPerMillionMicroUsd,
    ),
    cachedInputPerMillionMicroUsd: next(
      requested.cachedInputPerMillionMicroUsd,
      replaced?.cachedInputPerMillionMicroUsd,
    ),
    audioInputPerMillionMicroUsd: next(
      requested.audioInputPerMillionMicroUsd,
      replaced?.audioInputPerMillionMicroUsd,
    ),
    cachedAudioInputPerMillionMicroUsd: next(
      requested.cachedAudioInputPerMillionMicroUsd,
      replaced?.cachedAudioInputPerMillionMicroUsd,
    ),
    cacheWritePerMillionMicroUsd: next(
      requested.cacheWritePerMillionMicroUsd,
      replaced?.cacheWritePerMillionMicroUsd,
    ),
    reasoningPerMillionMicroUsd: next(
      requested.reasoningPerMillionMicroUsd,
      replaced?.reasoningPerMillionMicroUsd,
    ),
    longContextThresholdTokens: next(
      requested.longContextThresholdTokens,
      replaced?.longContextThresholdTokens,
    ),
    longContextInputPerMillionMicroUsd: next(
      requested.longContextInputPerMillionMicroUsd,
      replaced?.longContextInputPerMillionMicroUsd,
    ),
    longContextCachedInputPerMillionMicroUsd: next(
      requested.longContextCachedInputPerMillionMicroUsd,
      replaced?.longContextCachedInputPerMillionMicroUsd,
    ),
    longContextOutputPerMillionMicroUsd: next(
      requested.longContextOutputPerMillionMicroUsd,
      replaced?.longContextOutputPerMillionMicroUsd,
    ),
    imagePerUnitMicroUsd: next(requested.imagePerUnitMicroUsd, replaced?.imagePerUnitMicroUsd),
    audioPerUnitMicroUsd: next(requested.audioPerUnitMicroUsd, replaced?.audioPerUnitMicroUsd),
    videoPerUnitMicroUsd: next(requested.videoPerUnitMicroUsd, replaced?.videoPerUnitMicroUsd),
    toolCallPerUnitMicroUsd: next(
      requested.toolCallPerUnitMicroUsd,
      replaced?.toolCallPerUnitMicroUsd,
    ),
    searchCallPerUnitMicroUsd: next(
      requested.searchCallPerUnitMicroUsd,
      replaced?.searchCallPerUnitMicroUsd,
    ),
    codeRunPerUnitMicroUsd: next(
      requested.codeRunPerUnitMicroUsd,
      replaced?.codeRunPerUnitMicroUsd,
    ),
    ttsPerCharacterMicroUsd: next(
      requested.ttsPerCharacterMicroUsd,
      replaced?.ttsPerCharacterMicroUsd,
    ),
  };
}

// BigInt → number at the boundary. Every rate is micro-USD per million tokens,
// which for even the most expensive frontier model is ~10^8 — comfortably
// inside the safe-integer range. The DB column stays BigInt so a future
// repricing cannot overflow it, and the conversion is checked rather than
// assumed.
function toSafeNumber(value: bigint | null): number | null {
  if (value === null) {
    return null;
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < 0n) {
    throw new RangeError('model cost rate is outside the safe integer range');
  }
  return Number(value);
}

// A model is PRICED when both the input and output rates are known, or when it is priced per
// artifact (a picture, a second of audio or video, a character of speech: `isPerUnitPriced`). Anything
// less cannot bound a request's cost, and an unbounded cost on a limited plan is a liability —
// never a free model. A per-unit price published through the admin form with no token rates is
// priced; before this it read as UNPRICED and the wallet refused it.
export function toModelCostSnapshot(record: ModelCostVersion): ModelCostSnapshot {
  const rates: ModelCostRates = {
    provider: record.provider,
    model: record.modelKey,
    version: record.version,
    currency: record.currency,
    inputPerMillionMicroUsd: toSafeNumber(record.inputPerMillionMicroUsd),
    outputPerMillionMicroUsd: toSafeNumber(record.outputPerMillionMicroUsd),
    cachedInputPerMillionMicroUsd: toSafeNumber(record.cachedInputPerMillionMicroUsd),
    audioInputPerMillionMicroUsd: toSafeNumber(record.audioInputPerMillionMicroUsd),
    cachedAudioInputPerMillionMicroUsd: toSafeNumber(record.cachedAudioInputPerMillionMicroUsd),
    cacheWritePerMillionMicroUsd: toSafeNumber(record.cacheWritePerMillionMicroUsd),
    reasoningPerMillionMicroUsd: toSafeNumber(record.reasoningPerMillionMicroUsd),
    imagePerUnitMicroUsd: toSafeNumber(record.imagePerUnitMicroUsd),
    audioPerUnitMicroUsd: toSafeNumber(record.audioPerUnitMicroUsd),
    videoPerUnitMicroUsd: toSafeNumber(record.videoPerUnitMicroUsd),
    toolCallPerUnitMicroUsd: toSafeNumber(record.toolCallPerUnitMicroUsd),
    searchCallPerUnitMicroUsd: toSafeNumber(record.searchCallPerUnitMicroUsd),
    ttsPerCharacterMicroUsd: toSafeNumber(record.ttsPerCharacterMicroUsd),
    longContextThresholdTokens: toSafeNumber(record.longContextThresholdTokens),
    longContextInputPerMillionMicroUsd: toSafeNumber(record.longContextInputPerMillionMicroUsd),
    longContextCachedInputPerMillionMicroUsd: toSafeNumber(
      record.longContextCachedInputPerMillionMicroUsd,
    ),
    longContextOutputPerMillionMicroUsd: toSafeNumber(record.longContextOutputPerMillionMicroUsd),
    costClass: PRISMA_TO_SHARED_COST_CLASS[record.costClass],
    isAdminOverride: record.isAdminOverride,
    effectiveFrom: record.effectiveFrom.toISOString(),
    lastVerifiedAt: record.lastVerifiedAt ? record.lastVerifiedAt.toISOString() : null,
    source: record.source,
  };
  return {
    ...rates,
    // Own column, apart from plugin tool turns and search; null = none published, 0 = a known zero.
    codeRunPerUnitMicroUsd: toSafeNumber(record.codeRunPerUnitMicroUsd),
    isPriced: hasUsablePricing(rates),
    // A row read from the registry IS this model's own published price.
    // Only providerFallbackSnapshot sets this true.
    isFallbackRate: false,
    localComputeOwnership: record.localComputeOwnership,
  };
}

// True when a synced rate set is byte-for-byte what is already stored, so the
// sync can refresh `lastVerifiedAt` instead of minting a pointless new version.
export function ratesAreUnchanged(record: ModelCostVersion, incoming: ModelCostRateInput): boolean {
  return (
    record.inputPerMillionMicroUsd === incoming.inputPerMillionMicroUsd &&
    record.outputPerMillionMicroUsd === incoming.outputPerMillionMicroUsd &&
    record.cachedInputPerMillionMicroUsd === incoming.cachedInputPerMillionMicroUsd &&
    record.audioInputPerMillionMicroUsd === incoming.audioInputPerMillionMicroUsd &&
    record.cachedAudioInputPerMillionMicroUsd === incoming.cachedAudioInputPerMillionMicroUsd &&
    record.cacheWritePerMillionMicroUsd === incoming.cacheWritePerMillionMicroUsd &&
    record.reasoningPerMillionMicroUsd === incoming.reasoningPerMillionMicroUsd &&
    record.longContextThresholdTokens === incoming.longContextThresholdTokens &&
    record.longContextInputPerMillionMicroUsd === incoming.longContextInputPerMillionMicroUsd &&
    record.longContextCachedInputPerMillionMicroUsd ===
      incoming.longContextCachedInputPerMillionMicroUsd &&
    record.longContextOutputPerMillionMicroUsd === incoming.longContextOutputPerMillionMicroUsd &&
    record.imagePerUnitMicroUsd === incoming.imagePerUnitMicroUsd &&
    record.audioPerUnitMicroUsd === incoming.audioPerUnitMicroUsd &&
    record.videoPerUnitMicroUsd === incoming.videoPerUnitMicroUsd &&
    record.toolCallPerUnitMicroUsd === incoming.toolCallPerUnitMicroUsd &&
    record.searchCallPerUnitMicroUsd === incoming.searchCallPerUnitMicroUsd &&
    (record.codeRunPerUnitMicroUsd ?? null) === (incoming.codeRunPerUnitMicroUsd ?? null) &&
    record.ttsPerCharacterMicroUsd === incoming.ttsPerCharacterMicroUsd
  );
}
