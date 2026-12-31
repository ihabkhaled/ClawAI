import type { EscalationChainStatus } from '@/enums';
import type { AnswerMessageRef } from '@/types/answer-pictures.types';
import type { DeepResearchAcceptedFlag } from '@/types/deep-research-surface.types';
import type { UseOrchestrationComposerReturn } from '@/types/hook.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { NarrationEntry } from '@/types/narration.types';
import type { OrchestrationStage } from '@/types/orchestration.types';
import type {
  DeepResearchSurfaceFields,
  OrchestrationResearchPayload,
} from '@/types/research.types';

import type { AdvancedModuleModelSelection } from './advanced-model-selection.types';

/**
 * One tier of an escalation chain.
 *
 * Research lives HERE, per step, not on the request — `escalationStepSchema`
 * in chat-service is the one lab DTO that never spread `researchFields` at the
 * top level. The frontend therefore fans the single chosen mode into every
 * step; chat-messages.service.ts then picks the first non-NONE step mode back
 * out as the chain-level mode it gates and enriches with.
 */
export type EscalationChainStep = OrchestrationResearchPayload & {
  provider: string;
  model: string;
  qualityThreshold?: number;
};

export type EscalationStepResult = {
  step: number;
  provider: string;
  model: string;
  content: string | null;
  qualityScore: number;
  passed: boolean;
  latencyMs: number;
  errorMessage: string | null;
};

export type EscalationChainMetadata = {
  escalationChain: true;
  stepUsed: number;
  totalSteps: number;
  escalated: boolean;
  status: EscalationChainStatus;
  stepResults: EscalationStepResult[];
  finalProvider: string;
  finalModel: string;
};

export type EscalationChainSynthesisState = {
  content: string;
  metadata: EscalationChainMetadata;
  message?: AnswerMessageRef;
};

export type EscalationChainRequest = DeepResearchSurfaceFields & {
  threadId?: string;
  content: string;
  chain: EscalationChainStep[];
  fileIds?: string[];
};

export type EscalationChainResponse = DeepResearchAcceptedFlag & {
  messageId: string;
  threadId: string;
  prompt: string;
};

export type UseEscalationSendResult = {
  send: (data: EscalationChainRequest) => void;
  result: EscalationChainResponse | undefined;
  isPending: boolean;
  isError: boolean;
};

export type UseEscalationPollResult = {
  synthesisMessage: EscalationChainSynthesisState | null;
  isPolling: boolean;
  isSynthesisReady: boolean;
  isEscalationError: boolean;
  handleViewInThread: () => void;
};

export type UseEscalationPageReturn = {
  /** The run's thread; null until the server has made it. */
  threadId: string | null;
  t: TranslateFunction;
  // The PRIMARY model (step 1 of the escalation chain). Surfaced through
  // <OrchestrationSingleModelSelect> in the shared orchestration shell.
  // Submit is gated on `selectedModel !== null` AND prompt is non-empty.
  selectedModel: AdvancedModuleModelSelection;
  setSelectedModel: (selection: AdvancedModuleModelSelection) => void;
  // Additional escalation steps beyond the primary. The total chain
  // submitted to the BE is `[selectedModel, ...additionalChainModels]`.
  // BE enforces total chain length ≥ MIN_CHAIN_STEPS (2) and ≤ MAX_CHAIN_STEPS (5).
  additionalChainModels: EscalationChainStep[];
  prompt: string;
  setPrompt: (value: string) => void;
  handleAddModel: (provider: string, model: string) => void;
  handleRemoveModel: (index: number) => void;
  handleMoveUp: (index: number) => void;
  handleMoveDown: (index: number) => void;
  handleSend: () => void;
  isPending: boolean;
  isError: boolean;
  // True iff the user can submit right now: a primary model is picked,
  // the prompt is non-empty, the combined chain length is within bounds,
  // and no run is currently in flight.
  canSubmit: boolean;
  selectionError: string | null;
  // Live progress projected from chat-service SSE `orchestration_stage`
  // events for the current threadId. Drives the shell's stage timeline.
  stages: OrchestrationStage[];
  /** The work log while the lab runs: big files read in parts, long answers written in parts. */
  narration: NarrationEntry[];
  synthesisMessage: EscalationChainSynthesisState | null;
  isPolling: boolean;
  isSynthesisReady: boolean;
  handleViewInThread: () => void;
  errorMessage: string | null;
  composer: UseOrchestrationComposerReturn;
};
