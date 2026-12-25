import { type RouterModelRegistryUpsert } from '../../router-models/types/router-model-registry.types';
import { type ModalityKind, type PrivacyClass, type QualityTier } from '../../../generated/prisma';
import { type ModelIntelligenceEnrichment } from '../../router-models/types/model-intelligence.types';

export type UpstreamModelSnapshot = {
  provider: string;
  modelKey: string;
  displayName: string;
  family?: string;
  isLocal?: boolean;
  modalitiesIn?: ModalityKind[];
  modalitiesOut?: ModalityKind[];
  contextWindowTokens?: number;
  maxOutputTokens?: number;
  inputCostPer1M?: number;
  outputCostPer1M?: number;
  // Provider-published prices as integer micro-USD per million tokens (the
  // connector's models snapshot). Absent means the provider published none.
  inputCostPerMTokMicroUsd?: number;
  outputCostPerMTokMicroUsd?: number;
  cachedInputCostPerMTokMicroUsd?: number;
  audioInputCostPerMTokMicroUsd?: number;
  cachedAudioInputCostPerMTokMicroUsd?: number;
  imageOutputCostPerMTokMicroUsd?: number;
  // The listing's long-prompt tier: over the threshold the whole request bills at these.
  longContextPrices?: {
    thresholdTokens: number;
    inputCostPerMTokMicroUsd?: number;
    cachedInputCostPerMTokMicroUsd?: number;
    outputCostPerMTokMicroUsd?: number;
  };
  qualityTier?: QualityTier;
  privacySupport?: PrivacyClass;
  // A local runtime's own size string for the file it runs ("7.6B", "671B (37B
  // active)"), forwarded by ollama-service and llamacpp-service. Cloud
  // connectors send none; their counts come from the published-count rules.
  parameterCount?: string;
  // Phase 3: optional richer intelligence block. Sync sources that can
  // provide it (llamacpp catalog, advanced connector controllers) include
  // it directly; otherwise the sync manager falls back to the curated cloud
  // table + local family heuristics.
  intelligence?: ModelIntelligenceEnrichment;
};

export type SyncProviderResult = {
  provider: string;
  source: string;
  upstreamCount: number;
  upsertedCount: number;
  skippedCount: number;
  status: 'OK' | 'UPSTREAM_404' | 'UPSTREAM_ERROR';
  errorMessage?: string;
};

export type SnapshotFetchOutcome =
  | { status: 'OK'; models: UpstreamModelSnapshot[] }
  | { status: 'UPSTREAM_404' }
  | { status: 'UPSTREAM_ERROR'; message: string };

export type SyncRunResult = {
  runStartedAt: string;
  runFinishedAt: string;
  durationMs: number;
  totals: {
    upstreamCount: number;
    upsertedCount: number;
    skippedCount: number;
  };
  perProvider: SyncProviderResult[];
};

/** A listed model with the registry upsert built for it. */
export type PreparedSyncRow = RouterModelRegistryUpsert & { upstream: UpstreamModelSnapshot };
