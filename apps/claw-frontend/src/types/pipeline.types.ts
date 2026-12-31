import type { AnswerMessageRef } from '@/types/answer-pictures.types';
import type { DeepResearchAcceptedFlag } from '@/types/deep-research-surface.types';

import type {
  AdvancedModuleModelSelection,
  AdvancedModelSelectionPayload,
} from './advanced-model-selection.types';
import type { UseOrchestrationComposerReturn } from './hook.types';
import type { TranslateFunction } from './i18n.types';
import type { NarrationEntry } from './narration.types';
import type { OrchestrationStage } from './orchestration.types';
import type { OrchestrationResearchPayload } from './research.types';

export type PipelineStageResult = {
  stageName: string;
  model: string;
  output: string;
  latencyMs: number;
};

export type PipelineMetadata = {
  pipeline: boolean;
  template: string;
  stages: PipelineStageResult[];
  stageCount: number;
};

export type PipelineResult = {
  content: string;
  metadata: PipelineMetadata;
  message?: AnswerMessageRef;
};

export type SendPipelinePayload = AdvancedModelSelectionPayload &
  OrchestrationResearchPayload & {
    content: string;
    template: string;
    fileIds?: string[];
  };

export type SendPipelineResult = DeepResearchAcceptedFlag & {
  messageId: string;
  threadId: string;
};

export type UseSendPipelineResult = {
  mutate: (payload: SendPipelinePayload) => void;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  data: SendPipelineResult | undefined;
};

export type UsePipelinePollResult = {
  pipelineResult: PipelineResult | null;
  isPolling: boolean;
  isPipelineReady: boolean;
  isPipelineError: boolean;
  handleViewInThread: () => void;
};

export type UsePipelinePageReturn = {
  /** The run's thread; null until the server has made it. */
  threadId: string | null;
  t: TranslateFunction;
  content: string;
  setContent: (value: string) => void;
  template: string;
  setTemplate: (value: string) => void;
  selectedModel: AdvancedModuleModelSelection;
  setSelectedModel: (value: AdvancedModuleModelSelection) => void;
  handleSend: () => void;
  canSend: boolean;
  canSubmit: boolean;
  isPending: boolean;
  isError: boolean;
  isPipelineError: boolean;
  pipelineResult: PipelineResult | null;
  isPolling: boolean;
  isPipelineReady: boolean;
  stages: OrchestrationStage[];
  /** The work log while the lab runs: big files read in parts, long answers written in parts. */
  narration: NarrationEntry[];
  hasProgress: boolean;
  errorMessage: string | null;
  handleViewInThread: () => void;
  composer: UseOrchestrationComposerReturn;
};
