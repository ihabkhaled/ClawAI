import type { ComplexityClass, ExplanationWeight, RoutingMode } from '@/enums';

import type { FormFieldErrors } from './component.types';

export type ExplanationFactor = {
  factor: string;
  value: string;
  weight: ExplanationWeight;
  description: string;
};

export type RejectedEntry = {
  provider: string;
  reason: string;
};

export type RoutingExplanation = {
  summary: string;
  factors: ExplanationFactor[];
  rejected: RejectedEntry[];
};

export type RoutingConfig = {
  id: string;
  mode: RoutingMode;
  defaultModel: string | null;
  fallbackModel: string | null;
  maxRetries: number;
  timeoutMs: number;
  updatedAt: string;
};

export type UpdateRoutingRequest = {
  mode: RoutingMode;
  defaultModel?: string;
  fallbackModel?: string;
  maxRetries?: number;
  timeoutMs?: number;
};

export type RoutingPolicy = {
  id: string;
  name: string;
  routingMode: RoutingMode;
  priority: number;
  isActive: boolean;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type RoutingDecision = {
  id: string;
  messageId: string | null;
  threadId: string;
  selectedProvider: string;
  selectedModel: string;
  routingMode: RoutingMode;
  confidence: number | null;
  reasonTags: string[];
  privacyClass: string | null;
  costClass: string | null;
  fallbackProvider: string | null;
  fallbackModel: string | null;
  complexityClass: ComplexityClass | null;
  explanation: RoutingExplanation | null;
  routingDurationMs: number | null;
  createdAt: string;
};

export type LocalModel = {
  id: string;
  name: string;
  tag: string;
  runtime: string;
  sizeBytes: number | null;
  family: string | null;
  parameters: string | null;
  category: string | null;
  isInstalled: boolean;
  roles: { role: string; isActive: boolean }[];
};

export type CreatePolicyRequest = {
  name: string;
  routingMode: RoutingMode;
  priority: number;
  isActive: boolean;
  config: Record<string, unknown>;
};

export type UpdatePolicyRequest = Partial<CreatePolicyRequest>;

export type PullModelRequest = { modelName: string; runtime: string };
export type AssignRoleRequest = { modelId: string; role: string };

export type PoliciesListResponse = {
  data: RoutingPolicy[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};

export type DecisionsListResponse = {
  data: RoutingDecision[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};

export type LocalModelsListResponse = {
  data: LocalModel[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};

export type RuntimesListResponse = string[];

export type RuntimeHealthResponse = {
  status: string;
  runtime: string;
  latencyMs: number;
};

export type EvaluateRouteRequest = {
  threadId: string;
  content: string;
};

export type EvaluateRouteResponse = {
  provider: string;
  model: string;
  routingMode: RoutingMode;
  confidence: number | null;
  reasonTags: string[];
  complexityClass: ComplexityClass | null;
  explanation: RoutingExplanation | null;
  routingDurationMs: number | null;
};

export type UpdatePolicyParams = {
  id: string;
  data: UpdatePolicyRequest;
};

export type PolicyFormStateParams = {
  open: boolean;
  policy?: RoutingPolicy | null;
  onSubmit: (data: CreatePolicyRequest) => void;
  onOpenChange: (open: boolean) => void;
};

export type PolicyFormStateReturn = {
  routingModeOptions: RoutingMode[];
  name: string;
  setName: (value: string) => void;
  routingMode: RoutingMode;
  setRoutingMode: (value: RoutingMode) => void;
  priority: number;
  setPriority: (value: number) => void;
  isActive: boolean;
  setIsActive: (value: boolean) => void;
  weightsJsonText: string;
  setWeightsJsonText: (value: string) => void;
  weightsJsonError: string | null;
  fieldErrors: FormFieldErrors;
  isEditing: boolean;
  pendingLabel: string;
  submitLabel: string;
  handleSubmit: (e: React.FormEvent) => void;
};
