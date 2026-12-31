import type { ConsensusConfidenceLevel, ConsensusModelStatus } from '@/enums';
import type { AnswerMessageRef } from '@/types/answer-pictures.types';
import type { DeepResearchAcceptedFlag } from '@/types/deep-research-surface.types';

import type { ModelSelection } from './component.types';
import type { UseOrchestrationComposerReturn } from './hook.types';
import type { NarrationEntry } from './narration.types';
import type { OrchestrationStage } from './orchestration.types';
import type { OrchestrationResearchPayload } from './research.types';

export type ConsensusModelBreakdown = {
  provider: string;
  model: string;
  contentLength: number;
  status: ConsensusModelStatus;
};

export type ConsensusAnalysis = {
  agreementScore: number;
  agreements: string[];
  disagreements: string[];
  contradictions: string[];
  confidenceLevel: ConsensusConfidenceLevel;
  synthesisRationale: string;
};

export type ConsensusMetadata = {
  consensusSynthesis: true;
  consensusGroupId: string;
  agreementScore: number;
  agreements: string[];
  disagreements: string[];
  contradictions: string[];
  confidenceLevel: ConsensusConfidenceLevel;
  synthesisRationale: string;
  modelBreakdown: ConsensusModelBreakdown[];
  finalAnswer?: string;
};

export type ConsensusRequest = OrchestrationResearchPayload & {
  threadId?: string;
  content: string;
  models: Array<{ provider: string; model: string }>;
  fileIds?: string[];
};

export type ConsensusResponse = DeepResearchAcceptedFlag & {
  messageId: string;
  threadId: string;
  prompt: string;
};

export type UseConsensusSendResult = {
  send: (data: ConsensusRequest) => void;
  result: ConsensusResponse | undefined;
  isPending: boolean;
  isError: boolean;
};

export type ConsensusSynthesisState = {
  content: string;
  metadata: ConsensusMetadata;
  message?: AnswerMessageRef;
};

export type UseConsensusPollResult = {
  synthesisMessage: ConsensusSynthesisState | null;
  isPolling: boolean;
  isSynthesisReady: boolean;
  isConsensusError: boolean;
  handleViewInThread: () => void;
};

export type UseConsensusPageReturn = {
  /** The run's thread; null until the server has made it. */
  threadId: string | null;
  t: (key: string, params?: Record<string, string | number>) => string;
  selectedModels: Array<{ provider: string; model: string }>;
  prompt: string;
  setPrompt: (value: string) => void;
  handleToggleModel: (provider: string, model: string, checked: boolean) => void;
  handleSend: () => void;
  isPending: boolean;
  /** The send is in flight or the background run has not produced its synthesis yet. */
  isRunning: boolean;
  isError: boolean;
  canSend: boolean;
  canSubmit: boolean;
  selectionError: string | null;
  synthesisMessage: ConsensusSynthesisState | null;
  isPolling: boolean;
  isSynthesisReady: boolean;
  handleViewInThread: () => void;
  selectedModel: ModelSelection | null;
  setSelectedModel: (model: ModelSelection | null) => void;
  stages: OrchestrationStage[];
  /** The work log while the lab runs: big files read in parts, long answers written in parts. */
  narration: NarrationEntry[];
  hasProgress: boolean;
  errorMessage: string | null;
  composer: UseOrchestrationComposerReturn;
};
