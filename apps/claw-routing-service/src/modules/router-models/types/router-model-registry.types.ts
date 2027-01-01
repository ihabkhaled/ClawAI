import {
  type CostClass,
  type CostConfidence,
  type DomainTag,
  type LatencyClass,
  type ModalityKind,
  type ModelLifecycle,
  type PrivacyClass,
  type QualityTier,
  type RouterModelRegistryCreateInput,
} from '../../../generated/prisma';
import type { REGISTRY_DECIMAL_FIELDS } from '../constants/router-models.constants';

type RegistryDecimalField = (typeof REGISTRY_DECIMAL_FIELDS)[number];

/** Registry write data as callers hand it over: the Decimal columns as plain numbers. */
type PlainDecimals<Input> = Omit<Input, RegistryDecimalField> &
  Partial<Record<RegistryDecimalField, number | null>>;

export type RouterModelRegistryCreate = PlainDecimals<RouterModelRegistryCreateInput>;
export type RouterModelRegistryUpdate = Partial<RouterModelRegistryCreate>;

export type RouterModelRegistryRecord = {
  id: string;
  provider: string;
  modelKey: string;
  displayName: string;
  family: string | null;
  connectorId: string | null;
  runtimeId: string | null;
  isLocal: boolean;
  isRouterOnly: boolean;
  isExecutionCapable: boolean;
  lifecycle: ModelLifecycle;
  modalitiesIn: readonly ModalityKind[];
  modalitiesOut: readonly ModalityKind[];
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  domainTags: readonly DomainTag[];
  notRecommendedFor: readonly DomainTag[];
  inputCostPer1M: string | null;
  outputCostPer1M: string | null;
  costConfidence: CostConfidence;
  costClass: CostClass | null;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  latencyClass: LatencyClass | null;
  qualityTier: QualityTier;
  hallucinationRisk: string | null;
  judgeSuitability: boolean;
  searchSuitability: boolean;
  fallbackSuitability: boolean;
  privacySupport: PrivacyClass;
  metadataSource: string;
  externalCardUrl: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastSyncedAt: Date | null;
  // Semantic Router Flagship — Phase 3: enrichment fields
  supportsStreaming: boolean | null;
  supportsTools: boolean | null;
  supportsStructuredOutput: boolean | null;
  supportsVision: boolean | null;
  supportsAudioInput: boolean | null;
  supportsAudioOutput: boolean | null;
  supportsVideoInput: boolean | null;
  supportsFileInput: boolean | null;
  supportsEmbeddings: boolean | null;
  supportsLongContext: boolean | null;
  maxContextTokens: number | null;
  maxOutputTokensIntel: number | null;
  /** Total parameters in billions (0.5 = 500M, 1000 = 1T); null when the maker publishes none. */
  parameterCountBillions: number | null;
  /** Per-token share of a mixture-of-experts model, in billions; null for a dense or unknown model. */
  activeParameterCountBillions: number | null;
  domainStrengths: readonly string[];
  roleStrengths: readonly string[];
  weakDomains: readonly string[];
  bestFor: readonly string[];
  avoidFor: readonly string[];
  languageStrengths: readonly string[];
  qualityTierLabel: string | null;
  costClassLabel: string | null;
  costConfidenceLabel: string | null;
  estimatedInputCostPer1M: number | null;
  estimatedOutputCostPer1M: number | null;
  latencyClassLabel: string | null;
  privacyClassLabel: string | null;
  adminOverrideJson: Record<string, unknown> | null;
  lastEnrichedAt: Date | null;
};

export type RouterAdminOverrideRecord = {
  id: string;
  profileId: string;
  fieldName: string;
  fieldValue: unknown;
  reason: string | null;
  setBy: string;
  setAt: Date;
  isActive: boolean;
};

export type FindExecutionCandidatesFilter = {
  requiredModalitiesIn?: ModalityKind[];
  requiredModalitiesOut?: ModalityKind[];
  domain?: DomainTag;
  privacyClassMinimum?: PrivacyClass;
  excludeRouterOnly?: boolean;
  excludeProviders?: string[];
  /** Keep image/video/audio-output models; default false (text routing leaves them out). */
  includeMediaOutput?: boolean;
};

/** One row of a batched registry upsert. */
export type RouterModelRegistryUpsert = {
  provider: string;
  modelKey: string;
  create: RouterModelRegistryCreate;
  update: RouterModelRegistryUpdate;
  /** NEW is inserted with the others, SAME only has its timestamps moved, CHANGED is upserted. */
  state: 'NEW' | 'SAME' | 'CHANGED';
};
