import type { AnswerMessageRef } from '@/types/answer-pictures.types';
import type { DeepResearchAcceptedFlag } from '@/types/deep-research-surface.types';

import type {
  AdvancedModuleModelSelection,
  AdvancedModelSelectionPayload,
} from './advanced-model-selection.types';
import type { ModelSelection } from './component.types';
import type { UseOrchestrationComposerReturn } from './hook.types';
import type { TranslateFunction } from './i18n.types';
import type { NarrationEntry } from './narration.types';
import type { OrchestrationStage } from './orchestration.types';
import type { OrchestrationResearchPayload } from './research.types';

export type CandidateResult = {
  content: string;
  provider: string;
  model: string;
  latencyMs: number;
  qualityScore: number;
  qualityReasons: string[];
  rank: number;
};

export type BestOfNMetadata = {
  bestOfN: true;
  candidates: CandidateResult[];
  bestRank: number;
};

export type BestOfNResultState = {
  content: string;
  metadata: BestOfNMetadata;
  message?: AnswerMessageRef;
};

export type BestOfNRequest = AdvancedModelSelectionPayload &
  OrchestrationResearchPayload & {
    content: string;
    threadId?: string;
    n: number;
    models?: string[];
    /**
     * Attachments the run should see. Every orchestration payload carries this
     * field the same way: present only when the user picked something, never
     * sent as `[]`, so an empty selection reads on the backend as "no
     * attachments" rather than as an explicit empty list.
     */
    fileIds?: string[];
  };

export type BestOfNResponse = DeepResearchAcceptedFlag & {
  messageId: string;
  threadId: string;
};

export type UseBestOfNSendResult = {
  send: (data: BestOfNRequest) => void;
  result: BestOfNResponse | undefined;
  isPending: boolean;
  isError: boolean;
};

export type UseBestOfNPollResult = {
  bestOfNResult: BestOfNResultState | null;
  isPolling: boolean;
  isBestOfNReady: boolean;
  isBestOfNError: boolean;
  handleViewInThread: () => void;
};

export type UseBestOfNPageReturn = {
  /** The run's thread; null until the server has made it. */
  threadId: string | null;
  t: TranslateFunction;
  content: string;
  setContent: (v: string) => void;
  n: number;
  setN: (n: number) => void;
  selectedModel: AdvancedModuleModelSelection;
  setSelectedModel: (value: ModelSelection | null) => void;
  handleSend: () => void;
  canSend: boolean;
  // True iff the user has typed something AND picked a model. The
  // orchestration shell drives the submit button off this flag; the
  // legacy `canSend` is kept for backwards compatibility with callers
  // that also factor in the pending/polling state.
  canSubmit: boolean;
  isPending: boolean;
  isError: boolean;
  // Live orchestration stages projected from the chat-service SSE
  // channel. Empty until the first submission arrives; reset on
  // re-submission.
  stages: OrchestrationStage[];
  /** The work log while the lab runs: big files read in parts, long answers written in parts. */
  narration: NarrationEntry[];
  hasProgress: boolean;
  // Resolved user-facing error string (mutation error OR SSE error OR
  // poll-detected backend error). `null` when no error condition is
  // active. The shell renders this in an Alert variant=Error.
  errorMessage: string | null;
  bestOfNResult: BestOfNResultState | null;
  isPolling: boolean;
  isBestOfNReady: boolean;
  isBestOfNError: boolean;
  handleViewInThread: () => void;
  composer: UseOrchestrationComposerReturn;
};
