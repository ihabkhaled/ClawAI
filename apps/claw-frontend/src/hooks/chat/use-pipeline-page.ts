import { useCallback, useMemo, useState } from 'react';

import { PIPELINE_CONTENT_MIN_LENGTH } from '@/constants';
import { useChatStream } from '@/hooks/chat/use-chat-stream';
import { useOrchestrationComposer } from '@/hooks/chat/use-orchestration-composer';
import { usePipelinePoll } from '@/hooks/chat/use-pipeline-poll';
import { useSendPipeline } from '@/hooks/chat/use-send-pipeline';
import { useTranslation } from '@/lib/i18n';
import type { AdvancedModuleModelSelection, UsePipelinePageReturn } from '@/types';
import {
  buildAdvancedModelSelectionPayload,
  mapVisibleProgressStagesToOrchestrationStages,
} from '@/utilities';
import { hasSendableInput } from '@/utilities/composer-send.utility';

// Controller hook for the Pipeline Lab page.
//
// Orchestration model:
//   1. The page owns ONE controller hook (this one). The TSX layer renders
//      only — no other hook calls, no inline business logic.
//   2. `useSendPipeline` fires the mutation and exposes the new threadId.
//   3. `usePipelinePoll` periodically reads the assistant reply with the
//      `metadata.pipeline === true` marker (polling acts as a robust
//      fallback for the final result).
//   4. `useChatStream` subscribes to the chat-service SSE channel for the
//      same threadId. The pipeline backend lifts orchestration stages
//      onto RESPONSE_STREAMING events via `emitOrchestrationStage`, so
//      the stage timeline updates live in the output column.
//   5. `mapVisibleProgressStagesToOrchestrationStages` projects the chat
//      stream's VisibleProgressStage[] onto the OrchestrationStage[]
//      shape consumed by the shared <OrchestrationStageTimeline />.
//
// canSubmit gate: requires both a non-empty prompt AND a selectedModel —
// the shared <OrchestrationPageShell /> always picks a specific local
// model (no AUTO).
export function usePipelinePage(): UsePipelinePageReturn {
  const { t } = useTranslation();
  const [content, setContent] = useState('');
  const [template, setTemplate] = useState('analyze-reason-format');
  const [selectedModel, setSelectedModel] = useState<AdvancedModuleModelSelection>(null);
  const composer = useOrchestrationComposer(
    false,
    { value: content, onValueChange: setContent },
    selectedModel,
  );

  const { mutate, data: sendResult, isPending, isError } = useSendPipeline();

  const threadId = sendResult?.threadId ?? null;
  const { pipelineResult, isPolling, isPipelineReady, isPipelineError, handleViewInThread } =
    usePipelinePoll(threadId);

  const streamActive = threadId !== null && !isPipelineReady && !isPipelineError;
  const { progressStages, streamError, narration } = useChatStream(threadId ?? '', streamActive);

  const stages = useMemo(
    () => mapVisibleProgressStagesToOrchestrationStages(progressStages),
    [progressStages],
  );

  const trimmedContent = content.trim();
  const canSend =
    hasSendableInput(
      trimmedContent,
      composer.selectedFileIds.length,
      PIPELINE_CONTENT_MIN_LENGTH,
    ) &&
    !isPending &&
    !isPolling;
  const canSubmit = canSend && selectedModel !== null;
  const hasProgress = stages.length > 0;

  const errorMessage = (() => {
    if (isPipelineError) {
      return t('pipeline.sendFailed');
    }
    if (isError) {
      return t('pipeline.sendFailed');
    }
    if (streamError !== null && streamError !== '') {
      return streamError;
    }
    return null;
  })();

  const handleSend = useCallback((): void => {
    if (!canSubmit) {
      return;
    }
    // Deep research asks first (warnings, the price); the draft stays until the send goes out.
    composer.guardedSend(
      (deepResearchExtra) => {
        mutate({
          content: trimmedContent,
          template,
          ...buildAdvancedModelSelectionPayload(selectedModel),
          ...(composer.selectedFileIds.length > 0 ? { fileIds: composer.selectedFileIds } : {}),
          // Web research. Empty object when the mode is NONE, so "no research"
          // reaches the DTO as an absent field, exactly like `fileIds`.
          ...composer.sharedPayload,
          ...deepResearchExtra,
        });
        composer.clear();
      },
      { topic: trimmedContent, onRedacted: (text) => setContent(text.topic) },
    );
  }, [canSubmit, mutate, trimmedContent, template, selectedModel, composer]);

  return {
    threadId,
    t,
    content,
    setContent,
    template,
    setTemplate,
    selectedModel,
    setSelectedModel,
    handleSend,
    canSend,
    canSubmit,
    isPending,
    isError,
    isPipelineError,
    pipelineResult,
    isPolling,
    isPipelineReady,
    stages,
    narration,
    hasProgress,
    errorMessage,
    handleViewInThread,
    composer,
  };
}
