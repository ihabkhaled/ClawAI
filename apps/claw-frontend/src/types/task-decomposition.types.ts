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

export type SubTaskResult = {
  title: string;
  instruction: string;
  category: string;
  result: string;
  provider: string;
  model: string;
  latencyMs: number;
};

export type DecompositionMetadata = {
  decomposed: true;
  subTasks: SubTaskResult[];
};

export type DecompositionResultState = {
  content: string;
  metadata: DecompositionMetadata;
  message?: AnswerMessageRef;
};

export type DecomposeRequest = AdvancedModelSelectionPayload &
  OrchestrationResearchPayload & {
    content: string;
    threadId?: string;
    maxSubTasks?: number;
    fileIds?: string[];
  };

export type DecomposeResponse = DeepResearchAcceptedFlag & {
  messageId: string;
  threadId: string;
};

export type UseDecomposeSendResult = {
  send: (data: DecomposeRequest) => void;
  result: DecomposeResponse | undefined;
  isPending: boolean;
  isError: boolean;
};

export type UseDecomposePollResult = {
  decompositionResult: DecompositionResultState | null;
  isPolling: boolean;
  isDecompositionReady: boolean;
  isDecompositionError: boolean;
  handleViewInThread: () => void;
};

export type DecomposeMaxSubTasksSelectProps = {
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  t: TranslateFunction;
};

export type UseDecomposePageReturn = {
  /** The run's thread; null until the server has made it. */
  threadId: string | null;
  t: TranslateFunction;
  content: string;
  setContent: (v: string) => void;
  maxSubTasks: number;
  setMaxSubTasks: (n: number) => void;
  selectedModel: AdvancedModuleModelSelection;
  setSelectedModel: (value: AdvancedModuleModelSelection) => void;
  handleSend: () => void;
  canSend: boolean;
  canSubmit: boolean;
  isPending: boolean;
  isError: boolean;
  decompositionResult: DecompositionResultState | null;
  isPolling: boolean;
  isDecompositionReady: boolean;
  isDecompositionError: boolean;
  handleViewInThread: () => void;
  stages: OrchestrationStage[];
  /** The work log while the lab runs: big files read in parts, long answers written in parts. */
  narration: NarrationEntry[];
  hasProgress: boolean;
  errorMessage: string | null;
  composer: UseOrchestrationComposerReturn;
};
