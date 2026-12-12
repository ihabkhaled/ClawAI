/**
 * i18n key per code the API sends (words in code-labels-translations.ts). Every key is written out
 * in full so the key-reference guard and a search can see it; never build one from a code. Read the
 * maps through `codeLabel`, which shows a code this build does not know exactly as it came.
 */
import {
  CostConfidence,
  DomainTag,
  LatencyClass,
  ModalityKind,
  PrivacyClass,
  RouterModelLifecycle,
} from '@/enums/router-models.enum';

export const ROUTER_LIFECYCLE_LABEL_KEYS: Readonly<Record<RouterModelLifecycle, string>> = {
  [RouterModelLifecycle.ACTIVE]: 'codeLabels.registry.lifecycle.ACTIVE',
  [RouterModelLifecycle.PREVIEW]: 'codeLabels.registry.lifecycle.PREVIEW',
  [RouterModelLifecycle.DEPRECATED]: 'codeLabels.registry.lifecycle.DEPRECATED',
  [RouterModelLifecycle.DISABLED]: 'codeLabels.registry.lifecycle.DISABLED',
  [RouterModelLifecycle.REMOVED]: 'codeLabels.registry.lifecycle.REMOVED',
};

export const PRIVACY_CLASS_LABEL_KEYS: Readonly<Record<PrivacyClass, string>> = {
  [PrivacyClass.PUBLIC_OK]: 'codeLabels.registry.privacy.PUBLIC_OK',
  [PrivacyClass.CLOUD_PERMITTED]: 'codeLabels.registry.privacy.CLOUD_PERMITTED',
  [PrivacyClass.LOCAL_PREFERRED]: 'codeLabels.registry.privacy.LOCAL_PREFERRED',
  [PrivacyClass.LOCAL_ONLY]: 'codeLabels.registry.privacy.LOCAL_ONLY',
};

export const COST_CONFIDENCE_LABEL_KEYS: Readonly<Record<CostConfidence, string>> = {
  [CostConfidence.EXACT]: 'codeLabels.registry.costConfidence.EXACT',
  [CostConfidence.ESTIMATED]: 'codeLabels.registry.costConfidence.ESTIMATED',
  [CostConfidence.UNKNOWN]: 'codeLabels.registry.costConfidence.UNKNOWN',
};

export const LATENCY_CLASS_LABEL_KEYS: Readonly<Record<LatencyClass, string>> = {
  [LatencyClass.REALTIME]: 'codeLabels.registry.latencyClass.REALTIME',
  [LatencyClass.FAST]: 'codeLabels.registry.latencyClass.FAST',
  [LatencyClass.MEDIUM]: 'codeLabels.registry.latencyClass.MEDIUM',
  [LatencyClass.SLOW]: 'codeLabels.registry.latencyClass.SLOW',
  [LatencyClass.HEAVY]: 'codeLabels.registry.latencyClass.HEAVY',
};

export const MODALITY_LABEL_KEYS: Readonly<Record<ModalityKind, string>> = {
  [ModalityKind.TEXT]: 'codeLabels.registry.modality.TEXT',
  [ModalityKind.CODE]: 'codeLabels.registry.modality.CODE',
  [ModalityKind.IMAGE_INPUT]: 'codeLabels.registry.modality.IMAGE_INPUT',
  [ModalityKind.IMAGE_OUTPUT]: 'codeLabels.registry.modality.IMAGE_OUTPUT',
  [ModalityKind.AUDIO_INPUT]: 'codeLabels.registry.modality.AUDIO_INPUT',
  [ModalityKind.AUDIO_OUTPUT]: 'codeLabels.registry.modality.AUDIO_OUTPUT',
  [ModalityKind.VIDEO_INPUT]: 'codeLabels.registry.modality.VIDEO_INPUT',
  [ModalityKind.VIDEO_OUTPUT]: 'codeLabels.registry.modality.VIDEO_OUTPUT',
  [ModalityKind.FILE_INPUT]: 'codeLabels.registry.modality.FILE_INPUT',
  [ModalityKind.PDF_INPUT]: 'codeLabels.registry.modality.PDF_INPUT',
  [ModalityKind.SPREADSHEET_INPUT]: 'codeLabels.registry.modality.SPREADSHEET_INPUT',
  [ModalityKind.WEB_INPUT]: 'codeLabels.registry.modality.WEB_INPUT',
  [ModalityKind.YOUTUBE_INPUT]: 'codeLabels.registry.modality.YOUTUBE_INPUT',
  [ModalityKind.STRUCTURED_OUTPUT]: 'codeLabels.registry.modality.STRUCTURED_OUTPUT',
  [ModalityKind.TOOL_CALLING]: 'codeLabels.registry.modality.TOOL_CALLING',
  [ModalityKind.STREAMING]: 'codeLabels.registry.modality.STREAMING',
  [ModalityKind.EMBEDDING]: 'codeLabels.registry.modality.EMBEDDING',
};

export const DOMAIN_TAG_LABEL_KEYS: Readonly<Record<DomainTag, string>> = {
  [DomainTag.GENERAL]: 'codeLabels.registry.domain.GENERAL',
  [DomainTag.CODING]: 'codeLabels.registry.domain.CODING',
  [DomainTag.MEDICAL]: 'codeLabels.registry.domain.MEDICAL',
  [DomainTag.LEGAL]: 'codeLabels.registry.domain.LEGAL',
  [DomainTag.FINANCE]: 'codeLabels.registry.domain.FINANCE',
  [DomainTag.MARKETING]: 'codeLabels.registry.domain.MARKETING',
  [DomainTag.EDUCATION]: 'codeLabels.registry.domain.EDUCATION',
  [DomainTag.CREATIVE_WRITING]: 'codeLabels.registry.domain.CREATIVE_WRITING',
  [DomainTag.RESEARCH]: 'codeLabels.registry.domain.RESEARCH',
  [DomainTag.MECHANICAL]: 'codeLabels.registry.domain.MECHANICAL',
  [DomainTag.AUTOMOTIVE]: 'codeLabels.registry.domain.AUTOMOTIVE',
  [DomainTag.BIOLOGY]: 'codeLabels.registry.domain.BIOLOGY',
  [DomainTag.CHEMISTRY]: 'codeLabels.registry.domain.CHEMISTRY',
  [DomainTag.PHYSICS]: 'codeLabels.registry.domain.PHYSICS',
  [DomainTag.MULTIMEDIA]: 'codeLabels.registry.domain.MULTIMEDIA',
  [DomainTag.BUSINESS]: 'codeLabels.registry.domain.BUSINESS',
  [DomainTag.HR]: 'codeLabels.registry.domain.HR',
  [DomainTag.SALES]: 'codeLabels.registry.domain.SALES',
  [DomainTag.TRANSLATION]: 'codeLabels.registry.domain.TRANSLATION',
  [DomainTag.MENTAL_HEALTH]: 'codeLabels.registry.domain.MENTAL_HEALTH',
  [DomainTag.LITERATURE]: 'codeLabels.registry.domain.LITERATURE',
};

/** Download job statuses of the Ollama catalog and of the local frontier runtime. */
export const PULL_JOB_STATUS_LABEL_KEYS: Readonly<Record<string, string>> = {
  PENDING: 'codeLabels.pullStatus.PENDING',
  IN_PROGRESS: 'codeLabels.pullStatus.IN_PROGRESS',
  RUNNING: 'codeLabels.pullStatus.RUNNING',
  INSTALLING: 'codeLabels.pullStatus.INSTALLING',
  COMPLETED: 'codeLabels.pullStatus.COMPLETED',
  FAILED: 'codeLabels.pullStatus.FAILED',
  CANCELLED: 'codeLabels.pullStatus.CANCELLED',
};

/** Stages of a message's route path, as chat-service names them. */
export const ROUTE_STAGE_LABEL_KEYS: Readonly<Record<string, string>> = {
  router: 'codeLabels.messageDetails.stages.router',
  decision: 'codeLabels.messageDetails.stages.decision',
  research: 'codeLabels.messageDetails.stages.research',
  tool: 'codeLabels.messageDetails.stages.tool',
  execution: 'codeLabels.messageDetails.stages.execution',
  fallback: 'codeLabels.messageDetails.stages.fallback',
};

/** The bands `getConfidenceLabel` answers with. */
export const CONFIDENCE_LABEL_KEYS: Readonly<Record<string, string>> = {
  High: 'codeLabels.messageDetails.confidence.High',
  Medium: 'codeLabels.messageDetails.confidence.Medium',
  Low: 'codeLabels.messageDetails.confidence.Low',
  'N/A': 'common.notAvailable',
};

export const PROGRESS_STATUS_LABEL_KEYS: Readonly<Record<string, string>> = {
  completed: 'codeLabels.messageDetails.statuses.completed',
  error: 'codeLabels.messageDetails.statuses.error',
};
