import { useCallback, useMemo, useState } from 'react';

import { DECOMPOSE_CONTENT_MIN_LENGTH, DECOMPOSE_DEFAULT_MAX_SUB_TASKS } from '@/constants';
import { useDecomposePoll } from '@/hooks/chat/use-decompose-poll';
import { useOrchestrationComposer } from '@/hooks/chat/use-orchestration-composer';
import { useOrchestrationStages } from '@/hooks/chat/use-orchestration-stages';
import { useSendDecompose } from '@/hooks/chat/use-send-decompose';
import { useTranslation } from '@/lib/i18n';
import type { AdvancedModuleModelSelection, UseDecomposePageReturn } from '@/types';
import { buildAdvancedModelSelectionPayload, buildDecomposeStages } from '@/utilities';
import { hasSendableInput } from '@/utilities/composer-send.utility';

export function useDecomposePage(): UseDecomposePageReturn {
  const { t } = useTranslation();
  const [content, setContent] = useState('');
  const [maxSubTasks, setMaxSubTasks] = useState(DECOMPOSE_DEFAULT_MAX_SUB_TASKS);
  const [selectedModel, setSelectedModel] = useState<AdvancedModuleModelSelection>(null);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const composer = useOrchestrationComposer(
    false,
    { value: content, onValueChange: setContent },
    selectedModel,
  );

  const { send, result, isPending, isError } = useSendDecompose();

  const threadId = result?.threadId ?? null;
  const {
    decompositionResult,
    isPolling,
    isDecompositionReady,
    isDecompositionError,
    handleViewInThread,
  } = useDecomposePoll(threadId);
  // The stage rows come from the poll; the stream is read only for the run's work log.
  const { narration } = useOrchestrationStages(threadId, isPolling);

  // Legacy `canSend` gate stays in place for the in-place button label
  // logic. New `canSubmit` is the orchestration shell's gate: it requires
  // a selected model AND a non-empty prompt AND no in-flight run.
  const canSend =
    hasSendableInput(content, composer.selectedFileIds.length, DECOMPOSE_CONTENT_MIN_LENGTH) &&
    !isPending &&
    !isPolling;

  const canSubmit = canSend && selectedModel !== null;

  const handleSend = useCallback((): void => {
    if (!canSubmit) {
      return;
    }
    // Deep research asks first (warnings, the price); the draft stays until the send goes out.
    composer.guardedSend(
      (deepResearchExtra) => {
        setHasSubmitted(true);
        send({
          content: content.trim(),
          maxSubTasks,
          ...buildAdvancedModelSelectionPayload(selectedModel),
          ...(composer.selectedFileIds.length > 0 ? { fileIds: composer.selectedFileIds } : {}),
          // Web research. Empty object when the mode is NONE, so "no research"
          // reaches the DTO as an absent field, exactly like `fileIds`.
          ...composer.sharedPayload,
          ...deepResearchExtra,
        });
        composer.clear();
      },
      { topic: content.trim(), onRedacted: (text) => setContent(text.topic) },
    );
  }, [canSubmit, send, content, maxSubTasks, selectedModel, composer]);

  const isAnyError = isError || isDecompositionError;
  const errorMessage = isAnyError ? t('decompose.sendFailed') : null;

  const stages = useMemo(
    () =>
      buildDecomposeStages(
        {
          hasSubmitted,
          hasThreadId: threadId !== null,
          isPolling,
          isReady: isDecompositionReady,
          isError: isAnyError,
        },
        t,
      ),
    [hasSubmitted, threadId, isPolling, isDecompositionReady, isAnyError, t],
  );

  const hasProgress = stages.length > 0;

  return {
    threadId,
    t,
    content,
    setContent,
    maxSubTasks,
    setMaxSubTasks,
    selectedModel,
    setSelectedModel,
    handleSend,
    canSend,
    canSubmit,
    isPending,
    isError,
    decompositionResult,
    isPolling,
    isDecompositionReady,
    isDecompositionError,
    handleViewInThread,
    stages,
    narration,
    hasProgress,
    errorMessage,
    composer,
  };
}
