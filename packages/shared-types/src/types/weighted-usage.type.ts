import type { ModelCostClass } from '../enums/model-cost-class.enum';
import type { QuotaWindow } from '../enums/quota-window.enum';

// Raw provider token counts, kept alongside the normalized figure so reporting
// can still show what actually happened per modality.
export type RawTokenBreakdown = {
  inputTokens: number;
  cachedInputTokens: number;
  // Prompt tokens written into the provider's prompt cache (F093). DISJOINT from
  // `inputTokens` and `cachedInputTokens`, like every other bucket here. Priced
  // at `cacheWritePerMillionMicroUsd` when that rate is published, else at the
  // plain input rate. Optional: absent means zero.
  cacheWriteInputTokens?: number;
  // Fresh AUDIO input tokens, DISJOINT from `inputTokens`. Priced at
  // `audioInputPerMillionMicroUsd` when published, else the plain input rate.
  // Optional: absent means zero.
  audioInputTokens?: number;
  // CACHED audio input tokens, DISJOINT from `cachedInputTokens` and
  // `audioInputTokens`. Priced at `cachedAudioInputPerMillionMicroUsd` when
  // published, else like any cached token. Optional: absent means zero.
  cachedAudioInputTokens?: number;
  reasoningTokens: number;
  outputTokens: number;
  toolCalls: number;
  searchCalls: number;
  // Vendor code runs (a model's own sandbox), priced PER RUN at `codeRunPerUnitMicroUsd`. Optional: absent means zero.
  codeRuns?: number;
  // Images produced. Priced PER UNIT, not per token — an image endpoint returns
  // no token usage at all, so without this field an image generation prices at
  // exactly $0 and its whole credit hold is released. `imagePerUnitMicroUsd` was
  // stored, published and forwarded across three services before anything
  // summed it; this is the field that closes that loop.
  imageUnits: number;
  // Seconds of INPUT audio a speech-to-text call transcribed, priced at
  // `audioPerUnitMicroUsd` (which is therefore a per-SECOND rate). Optional so
  // every token-only breakdown built before unit metering stays valid; absent
  // means zero.
  audioSeconds?: number;
  // Characters a text-to-speech call synthesised, priced at
  // `ttsPerCharacterMicroUsd`. Optional for the same reason; absent means zero.
  ttsCharacters?: number;
  // Seconds of VIDEO a generation produced, priced at `videoPerUnitMicroUsd`
  // (a per-SECOND rate). Optional for the same reason; absent means zero.
  videoSeconds?: number;
};

// Versioned per-million pricing for one model, in integer micro-USD.
// Every field is nullable because providers publish different subsets; a null
// field contributes zero and lowers the confidence of the resulting estimate.
export type ModelCostRates = {
  provider: string;
  model: string;
  version: number;
  currency: string;
  inputPerMillionMicroUsd: number | null;
  outputPerMillionMicroUsd: number | null;
  cachedInputPerMillionMicroUsd: number | null;
  // Per million AUDIO input tokens, only where a provider prices audio apart
  // from text (some Gemini models). Absent or null = the plain input rate.
  audioInputPerMillionMicroUsd?: number | null;
  // Per million CACHED audio tokens, where a provider lists them apart from
  // other cached input (Gemini). Absent or null = the cached input rate, and
  // the input rate when there is none.
  cachedAudioInputPerMillionMicroUsd?: number | null;
  cacheWritePerMillionMicroUsd: number | null;
  reasoningPerMillionMicroUsd: number | null;
  // Per generated image.
  imagePerUnitMicroUsd: number | null;
  // Per SECOND of input audio (speech-to-text). Not per minute, not per token.
  audioPerUnitMicroUsd: number | null;
  videoPerUnitMicroUsd: number | null;
  toolCallPerUnitMicroUsd: number | null;
  searchCallPerUnitMicroUsd: number | null;
  // Per vendor code run. Absent or null = not published (the settlement then charges the hold, never zero);
  // 0 is a KNOWN zero (Gemini runs code free).
  codeRunPerUnitMicroUsd?: number | null;
  // Per character of text synthesised (text-to-speech).
  ttsPerCharacterMicroUsd: number | null;
  // Long-prompt price tier (Gemini Pro and GPT-5.x above a size their card names).
  // A request whose WHOLE prompt (fresh + cached + written + audio) is over the
  // threshold is billed at these rates, output included. All absent or null: one price.
  longContextThresholdTokens?: number | null;
  longContextInputPerMillionMicroUsd?: number | null;
  longContextCachedInputPerMillionMicroUsd?: number | null;
  longContextOutputPerMillionMicroUsd?: number | null;
  costClass: ModelCostClass;
  // True when an administrator pinned these values; automated sync must NEVER
  // overwrite an active admin override.
  isAdminOverride: boolean;
  effectiveFrom: string;
  lastVerifiedAt: string | null;
  source: string;
};

// A pre-execution hold. Reserving BEFORE the provider call is what makes the
// budget enforceable: by the time usage is known, the money is already spent.
export type QuotaReservation = {
  reservationId: string;
  userId: string;
  planId: string | null;
  subscriptionId: string | null;
  requestId: string;
  estimatedWeightedTokens: number;
  estimatedCostMicroUsd: number;
  createdAt: string;
};

// Which limit stopped a request. `window` is null for the provider-cost ceiling,
// which is not a token window.
export type QuotaRejection = {
  window: QuotaWindow | null;
  limit: number;
  used: number;
  requested: number;
  // Never populated for non-admin callers: cost ceilings are internal.
  isCostCeiling: boolean;
};

export type QuotaReservationOutcome =
  { ok: true; reservation: QuotaReservation } | { ok: false; rejection: QuotaRejection };

// Post-execution reconciliation: actual usage replaces the estimate and the
// difference is released back to every window it was held against.
export type QuotaFinalization = {
  reservationId: string;
  userId: string;
  provider: string;
  model: string;
  workflow: string;
  raw: RawTokenBreakdown;
  actualWeightedTokens: number;
  actualCostMicroUsd: number;
  // False when the provider reported no usage and registry estimates were used.
  costIsMeasured: boolean;
};
