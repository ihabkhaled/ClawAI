import { RoutingMode } from '@/enums';

import { MODEL_ROLE_LABEL_KEYS } from './ui-text-label.constants';

export const ROUTING_MODE_OPTIONS = Object.values(RoutingMode);

/** A conversation in one of these never uses a cloud model. */
export const LOCAL_ONLY_ROUTING_MODES: readonly RoutingMode[] = [
  RoutingMode.LOCAL_ONLY,
  RoutingMode.PRIVACY_FIRST,
];

/** The providers a model on this server is sent under. */
export const LOCAL_LAB_PROVIDERS: ReadonlySet<string> = new Set(['local-ollama', 'local-llamacpp']);

export const RUNTIME_TYPE_LABELS: Record<string, string> = {
  ollama: 'Ollama',
  llamacpp: 'llama.cpp',
  vllm: 'vLLM',
  lmstudio: 'LM Studio',
};

/** The role codes a local model can be given; the words are `MODEL_ROLE_LABEL_KEYS`. */
export const MODEL_ROLES = Object.keys(MODEL_ROLE_LABEL_KEYS);

export const POLICY_FORM_DEFAULTS = {
  name: '',
  routingMode: RoutingMode.AUTO,
  priority: 0,
  isActive: true,
  config: {} as Record<string, unknown>,
};

export const CONFIDENCE_THRESHOLDS = {
  HIGH: 0.8,
  MEDIUM: 0.5,
  LOW: 0,
};

export const POLICY_WEIGHT_DIMENSIONS = [
  'capability',
  'domain',
  'role',
  'modality',
  'cost',
  'latency',
  'health',
  'privacy',
  'learnedSuccess',
  'judgeTrust',
  'contextFit',
  'uncertaintyPenalty',
  'riskPenalty',
  'fallbackReliability',
] as const;

export const POLICY_WEIGHTS_SUM_TOLERANCE = 0.001;
