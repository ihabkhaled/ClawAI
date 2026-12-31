import type { RolePackName } from '@/enums/role-pack.enum';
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

export type RolePack = RolePackName;

export type RoleMemberResult = {
  role: string;
  model: string;
  output: string;
  latencyMs: number;
};

export type RolePackMetadata = {
  rolePack: boolean;
  pack: RolePack;
  members: RoleMemberResult[];
};

export type RolePackResult = {
  content: string;
  metadata: RolePackMetadata;
  message?: AnswerMessageRef;
};

export type SendRolePackPayload = AdvancedModelSelectionPayload &
  OrchestrationResearchPayload & {
    content: string;
    pack: RolePack;
    fileIds?: string[];
  };

export type SendRolePackResult = DeepResearchAcceptedFlag & {
  messageId: string;
  threadId: string;
};

export type UseSendRolePackResult = {
  mutate: (payload: SendRolePackPayload) => void;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  data: SendRolePackResult | undefined;
};

export type UseRolePackPollResult = {
  rolePackResult: RolePackResult | null;
  isPolling: boolean;
  isRolePackReady: boolean;
  isRolePackError: boolean;
  handleViewInThread: () => void;
};

export type UseRolePackPageReturn = {
  /** The run's thread; null until the server has made it. */
  threadId: string | null;
  t: TranslateFunction;
  content: string;
  setContent: (value: string) => void;
  pack: RolePack;
  setPack: (value: RolePack) => void;
  selectedModel: AdvancedModuleModelSelection;
  setSelectedModel: (value: AdvancedModuleModelSelection) => void;
  handleSend: () => void;
  canSend: boolean;
  // True iff the trimmed prompt is long enough AND a model has been
  // explicitly picked. Mirrors the OrchestrationPageShell submit gate.
  canSubmit: boolean;
  isPending: boolean;
  isError: boolean;
  isRolePackError: boolean;
  rolePackResult: RolePackResult | null;
  isPolling: boolean;
  isRolePackReady: boolean;
  handleViewInThread: () => void;
  // OrchestrationStageTimeline rows. The controller hook materialises the
  // submitting → running-roles → synthesizing pipeline from SSE events on
  // the chat-service stream channel; falls back to the mutation/poll
  // states when SSE is unavailable.
  stages: OrchestrationStage[];
  /** The work log while the lab runs: big files read in parts, long answers written in parts. */
  narration: NarrationEntry[];
  // Human-readable error surface for the OrchestrationPageShell's Alert.
  // null when there is no error.
  errorMessage: string | null;
  composer: UseOrchestrationComposerReturn;
};
