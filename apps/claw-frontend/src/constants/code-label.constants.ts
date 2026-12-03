/**
 * i18n key per code the API sends (words in code-labels-translations.ts). Read them through
 * `codeLabel`, which shows a code this build does not know exactly as it came.
 */
import {
  CostConfidence,
  DomainTag,
  LatencyClass,
  ModalityKind,
  PrivacyClass,
  RouterModelLifecycle,
} from '@/enums/router-models.enum';

const keysFor = (namespace: string, codes: readonly string[]): Readonly<Record<string, string>> =>
  Object.freeze(Object.fromEntries(codes.map((code) => [code, `${namespace}.${code}`])));

export const ROUTER_LIFECYCLE_LABEL_KEYS = keysFor(
  'codeLabels.registry.lifecycle',
  Object.values(RouterModelLifecycle),
);

export const PRIVACY_CLASS_LABEL_KEYS = keysFor(
  'codeLabels.registry.privacy',
  Object.values(PrivacyClass),
);

export const COST_CONFIDENCE_LABEL_KEYS = keysFor(
  'codeLabels.registry.costConfidence',
  Object.values(CostConfidence),
);

export const LATENCY_CLASS_LABEL_KEYS = keysFor(
  'codeLabels.registry.latencyClass',
  Object.values(LatencyClass),
);

export const MODALITY_LABEL_KEYS = keysFor(
  'codeLabels.registry.modality',
  Object.values(ModalityKind),
);

export const DOMAIN_TAG_LABEL_KEYS = keysFor(
  'codeLabels.registry.domain',
  Object.values(DomainTag),
);

/** Download job statuses of the Ollama catalog and of the local frontier runtime. */
export const PULL_JOB_STATUS_LABEL_KEYS = keysFor('codeLabels.pullStatus', [
  'PENDING',
  'IN_PROGRESS',
  'RUNNING',
  'INSTALLING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);

/** Stages of a message's route path, as chat-service names them. */
export const ROUTE_STAGE_LABEL_KEYS = keysFor('codeLabels.messageDetails.stages', [
  'router',
  'decision',
  'research',
  'tool',
  'execution',
  'fallback',
]);

/** The bands `getConfidenceLabel` answers with. */
export const CONFIDENCE_LABEL_KEYS = keysFor('codeLabels.messageDetails.confidence', [
  'High',
  'Medium',
  'Low',
]);

export const PROGRESS_STATUS_LABEL_KEYS = keysFor('codeLabels.messageDetails.statuses', [
  'completed',
  'error',
]);
