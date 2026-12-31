import { ModalityKind } from '../../../generated/prisma';

/// Image / video / audio OUTPUT modalities: a registry row carrying one is a
/// media model, left out of text-routing candidate lists.
export const MEDIA_MODALITY_KINDS: ModalityKind[] = [
  ModalityKind.IMAGE_OUTPUT,
  ModalityKind.VIDEO_OUTPUT,
  ModalityKind.AUDIO_OUTPUT,
];

/// Field names that, when modified via PATCH /routing/models/:id, also create
/// a `RouterAdminOverride` row so the change survives upstream syncs.
export const OVERRIDE_MANAGED_FIELDS: ReadonlyArray<string> = Object.freeze([
  'displayName',
  'family',
  'isRouterOnly',
  'isExecutionCapable',
  'lifecycle',
  'modalitiesIn',
  'modalitiesOut',
  'contextWindowTokens',
  'maxOutputTokens',
  'parameterCountBillions',
  'activeParameterCountBillions',
  'domainTags',
  'notRecommendedFor',
  'inputCostPer1M',
  'outputCostPer1M',
  'costConfidence',
  'costClass',
  'qualityTier',
  'hallucinationRisk',
  'judgeSuitability',
  'searchSuitability',
  'fallbackSuitability',
  'privacySupport',
  'externalCardUrl',
  'notes',
]);

/// Default page size for the registry list endpoint.
export const REGISTRY_LIST_DEFAULT_LIMIT = 50;

/// Field names mapped 1:1 between UpdateRouterModelDto and the Prisma update
/// input. `overrideReason` is intentionally excluded — the manager records it
/// in the override audit row, never on the registry row itself.
export const REGISTRY_UPDATE_FIELDS: ReadonlyArray<string> = Object.freeze([
  'provider',
  'modelKey',
  'displayName',
  'family',
  'connectorId',
  'runtimeId',
  'isLocal',
  'isRouterOnly',
  'isExecutionCapable',
  'lifecycle',
  'modalitiesIn',
  'modalitiesOut',
  'contextWindowTokens',
  'maxOutputTokens',
  'parameterCountBillions',
  'activeParameterCountBillions',
  'domainTags',
  'notRecommendedFor',
  'inputCostPer1M',
  'outputCostPer1M',
  'costConfidence',
  'costClass',
  'latencyP50Ms',
  'latencyP95Ms',
  'latencyClass',
  'qualityTier',
  'hallucinationRisk',
  'judgeSuitability',
  'searchSuitability',
  'fallbackSuitability',
  'privacySupport',
  'metadataSource',
  'externalCardUrl',
  'notes',
]);

/// SeedExecution.status is a free-form String in the schema (mirroring
/// auth-service and payment-service), so the two values this service writes are
/// named here rather than repeated as literals across the seed path.
export const SEED_STATUS_RUNNING = 'RUNNING';
export const SEED_STATUS_COMPLETED = 'COMPLETED';

/** The registry's Decimal columns: callers hand plain numbers, the repository converts them. */
export const REGISTRY_DECIMAL_FIELDS = [
  'inputCostPer1M',
  'outputCostPer1M',
  'hallucinationRisk',
  'parameterCountBillions',
  'activeParameterCountBillions',
] as const;
