/**
 * i18n key per status, stage or role code a screen used to print in English. Every key is written
 * out in full (never built from the code); read the maps with `codeLabel`, which shows a code this
 * build does not know exactly as it came. The words are in `ui-text-translations.ts` and, for the
 * health words, in `common`.
 */
import { ConnectorModelLifecycle } from '@/enums/connector-model-lifecycle.enum';
import { FileGenerationStatus } from '@/enums/file-generation-status.enum';
import { HealthStatus } from '@/enums/health-status.enum';
import { QualityTier } from '@/enums/router-models.enum';

/** A generated file's progress, shown while it is made and when it fails. */
export const FILE_GENERATION_STATUS_LABEL_KEYS: Readonly<Record<FileGenerationStatus, string>> = {
  [FileGenerationStatus.QUEUED]: 'uiText.fileStatus.queued',
  [FileGenerationStatus.STARTING]: 'uiText.fileStatus.starting',
  [FileGenerationStatus.GENERATING_CONTENT]: 'uiText.fileStatus.generatingContent',
  [FileGenerationStatus.CONVERTING]: 'uiText.fileStatus.converting',
  [FileGenerationStatus.FINALIZING]: 'uiText.fileStatus.finalizing',
  [FileGenerationStatus.FAILED]: 'uiText.fileStatus.failed',
  [FileGenerationStatus.TIMED_OUT]: 'uiText.fileStatus.timedOut',
  [FileGenerationStatus.CANCELLED]: 'uiText.fileStatus.cancelled',
  [FileGenerationStatus.COMPLETED]: 'uiText.fileStatus.completed',
};

/** The line shown before the server has reported any status. */
export const FILE_GENERATION_PREPARING_LABEL_KEY = 'uiText.fileStatus.preparing';

/**
 * A connector model's stage. The connector API sends ACTIVE, DEPRECATED, SUNSET or REMOVED (what the provider
 * says about a synced model); the lowercase release stages belong to the public catalogue.
 */
export const MODEL_LIFECYCLE_LABEL_KEYS: Readonly<Record<string, string>> = {
  [ConnectorModelLifecycle.ACTIVE]: 'adminConnectors.exposureUi.lifecycleActive',
  [ConnectorModelLifecycle.DEPRECATED]: 'adminConnectors.exposureUi.lifecycleDeprecated',
  [ConnectorModelLifecycle.SUNSET]: 'adminConnectors.exposureUi.lifecycleSunset',
  [ConnectorModelLifecycle.REMOVED]: 'adminConnectors.exposureUi.lifecycleRemoved',
  ga: 'uiText.modelLifecycle.ga',
  preview: 'uiText.modelLifecycle.preview',
  deprecated: 'uiText.modelLifecycle.deprecated',
  beta: 'uiText.modelLifecycle.beta',
};

/** What a local model is assigned to; several codes share one word. */
export const MODEL_ROLE_LABEL_KEYS: Readonly<Record<string, string>> = {
  ROUTER: 'uiText.modelRole.routing',
  FALLBACK: 'uiText.modelRole.chatting',
  REASONING: 'uiText.modelRole.reasoning',
  CODING: 'uiText.modelRole.coding',
  LOCAL_FALLBACK_CHAT: 'uiText.modelRole.chatting',
  LOCAL_REASONING: 'uiText.modelRole.reasoning',
  LOCAL_CODING: 'uiText.modelRole.coding',
  LOCAL_FILE_GENERATION: 'uiText.modelRole.fileGeneration',
  LOCAL_THINKING: 'uiText.modelRole.thinking',
  LOCAL_IMAGE_GENERATION: 'uiText.modelRole.imageGeneration',
};

/** A local model's catalogue category, which reads as the same words as its role. */
export const LOCAL_MODEL_CATEGORY_LABEL_KEYS: Readonly<Record<string, string>> = {
  GENERAL: 'uiText.modelRole.chatting',
  ROUTING: 'uiText.modelRole.routing',
  REASONING: 'uiText.modelRole.reasoning',
  CODING: 'uiText.modelRole.coding',
  THINKING: 'uiText.modelRole.thinking',
  FILE_GENERATION: 'uiText.modelRole.fileGeneration',
  IMAGE_GENERATION: 'uiText.modelRole.imageGeneration',
};

/** The words for a connector's sign-in method (OAuth 2.0 is a protocol name, written as is). */
export const CONNECTOR_AUTH_TYPE_LABEL_KEYS: Readonly<Record<string, string>> = {
  API_KEY: 'uiText.authType.apiKey',
  NONE: 'uiText.authType.none',
};

/** A local runtime's health, by the lowercase status the model service sends. */
export const HEALTH_STATUS_LABEL_KEYS: Readonly<Record<HealthStatus, string>> = {
  [HealthStatus.HEALTHY]: 'common.healthy',
  [HealthStatus.DEGRADED]: 'common.degraded',
  [HealthStatus.UNHEALTHY]: 'common.unhealthy',
};

/** An action's risk grade, in the words the automation settings already use. */
export const RISK_LABEL_KEYS: Readonly<Record<string, string>> = {
  LOW: 'adminAutomation.policies.riskLabel.LOW',
  MEDIUM: 'adminAutomation.policies.riskLabel.MEDIUM',
  HIGH: 'adminAutomation.policies.riskLabel.HIGH',
  CRITICAL: 'adminAutomation.policies.riskLabel.CRITICAL',
};

/** The router registry's quality grade. */
export const QUALITY_TIER_LABEL_KEYS: Readonly<Record<QualityTier, string>> = {
  [QualityTier.S]: 'uiText.qualityTier.S',
  [QualityTier.A]: 'uiText.qualityTier.A',
  [QualityTier.B]: 'uiText.qualityTier.B',
  [QualityTier.C]: 'uiText.qualityTier.C',
  [QualityTier.D]: 'uiText.qualityTier.D',
};
