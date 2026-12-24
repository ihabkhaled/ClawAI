import { type ModelCostRates } from '@claw/shared-types';
import {
  type CostClass,
  type CostConfidence,
  type LocalComputeOwnership,
  type ModelCostSource,
} from '../../../generated/prisma';

// Rates as supplied by a caller (admin edit, provider sync, seed). BigInt so a
// per-million micro-USD rate can never lose precision to a float.
export type ModelCostRateInput = {
  inputPerMillionMicroUsd: bigint | null;
  outputPerMillionMicroUsd: bigint | null;
  cachedInputPerMillionMicroUsd: bigint | null;
  audioInputPerMillionMicroUsd: bigint | null;
  cachedAudioInputPerMillionMicroUsd: bigint | null;
  cacheWritePerMillionMicroUsd: bigint | null;
  reasoningPerMillionMicroUsd: bigint | null;
  longContextThresholdTokens: bigint | null;
  longContextInputPerMillionMicroUsd: bigint | null;
  longContextCachedInputPerMillionMicroUsd: bigint | null;
  longContextOutputPerMillionMicroUsd: bigint | null;
  imagePerUnitMicroUsd: bigint | null;
  audioPerUnitMicroUsd: bigint | null;
  videoPerUnitMicroUsd: bigint | null;
  toolCallPerUnitMicroUsd: bigint | null;
  searchCallPerUnitMicroUsd: bigint | null;
  codeRunPerUnitMicroUsd: bigint | null;
  ttsPerCharacterMicroUsd: bigint | null;
};

// The four columns of a long-prompt tier.
export type ModelCostLongContextInput = Pick<
  ModelCostRateInput,
  | 'longContextThresholdTokens'
  | 'longContextInputPerMillionMicroUsd'
  | 'longContextCachedInputPerMillionMicroUsd'
  | 'longContextOutputPerMillionMicroUsd'
>;

export type PublishModelCostInput = ModelCostRateInput & {
  provider: string;
  modelKey: string;
  currency: string;
  costClass: CostClass;
  confidence: CostConfidence;
  source: ModelCostSource;
  isAdminOverride: boolean;
  localComputeOwnership: LocalComputeOwnership | null;
  createdByUserId: string | null;
  notes: string | null;
};

// What a writer asks to publish. A rate or class left `undefined` is carried over
// from the version being replaced; `null` clears a rate.
export type ModelCostPublishRequest = Omit<
  PublishModelCostInput,
  keyof ModelCostRateInput | 'costClass'
> &
  Partial<ModelCostRateInput> & { costClass?: CostClass };

// Why a synced rate was or was not applied. `skippedAdminOverride` is the case
// that matters: an automated scrape must never silently replace a
// hand-negotiated enterprise rate.
export type ApplySyncedCostResult =
  | { applied: true; version: number }
  | {
      applied: false;
      reason:
        | 'ADMIN_OVERRIDE_ACTIVE'
        | 'RATES_UNCHANGED'
        | 'PROVIDER_REPORTED_ACTIVE'
        | 'INVALID_PRICE'
        | 'NOT_A_TOKEN_MODEL'
        | 'IMPLAUSIBLE_CHANGE';
    };

// Prices a provider published for one model, integer micro-USD per million tokens.
export type PublishedModelPrices = {
  provider: string;
  modelKey: string;
  inputPerMillionMicroUsd: number | undefined;
  outputPerMillionMicroUsd: number | undefined;
  cachedInputPerMillionMicroUsd: number | undefined;
  // Published by some listings only (OpenRouter); absent keeps the stored rate.
  audioInputPerMillionMicroUsd?: number;
  cachedAudioInputPerMillionMicroUsd?: number;
  // The image OUTPUT token price of an image model, which `completion` does not carry.
  imageOutputPerMillionMicroUsd?: number;
  longContext?: PublishedLongContextPrices;
};

// A listing's long-prompt tier. Absent keeps the stored tier.
export type PublishedLongContextPrices = {
  thresholdTokens: number;
  inputPerMillionMicroUsd?: number;
  cachedInputPerMillionMicroUsd?: number;
  outputPerMillionMicroUsd?: number;
};

// What the chat service needs to price a request. `null` rates are propagated
// rather than defaulted so the caller can decide — an unpriced model is an
// unbounded liability on a limited plan, not a free one.
export type ModelCostSnapshot = ModelCostRates & {
  // The price of one provider-run code execution, apart from plugin tool turns and web search. Null = none
  // published (the tool is not sent); 0 = a known zero (the vendor bills tokens only).
  codeRunPerUnitMicroUsd: number | null;
  // False when nothing in the registry priced this model and the caller must
  // fail closed (or an administrator must explicitly allow it).
  isPriced: boolean;
  // True when these rates are NOT this model's own published price but a
  // deliberately pessimistic stand-in — the dearest rate the provider publishes
  // for any model. It bounds spend rather than blocking the request.
  //
  // It can over-charge and can never under-charge, which is the only direction
  // that keeps "a user can never exceed their credit" true. Surfaced so the
  // ledger can say so and an operator can see what still needs a real price.
  isFallbackRate: boolean;
  localComputeOwnership: LocalComputeOwnership | null;
};

// The numeric shape a validated DTO delivers, before it is widened to the
// BigInt columns. Kept separate from ModelCostRateInput so the conversion
// boundary is explicit rather than implied. An absent rate is one the request
// did not mention.
export type ModelCostRateDto = Partial<Record<keyof ModelCostRateInput, number | null>> & {
  provider: string;
  modelKey: string;
  currency: string;
  costClass?: CostClass;
  localComputeOwnership: LocalComputeOwnership | null;
  notes: string | null;
};

// A synced price that was refused, and why.
export type SyncedPriceRejection = Extract<ApplySyncedCostResult, { applied: false }>;
