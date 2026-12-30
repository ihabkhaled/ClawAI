import { useCallback, useState } from 'react';

import { COST_ENSEMBLE_CONTENT_MIN_LENGTH } from '@/constants';
import { useCostEnsemblePoll } from '@/hooks/chat/use-cost-ensemble-poll';
import { useOrchestrationComposer } from '@/hooks/chat/use-orchestration-composer';
import { useOrchestrationStages } from '@/hooks/chat/use-orchestration-stages';
import { useSendCostEnsemble } from '@/hooks/chat/use-send-cost-ensemble';
import { useTranslation } from '@/lib/i18n';
import type { AdvancedModuleModelSelection, UseCostEnsemblePageReturn } from '@/types';
import { buildAdvancedModelSelectionPayload } from '@/utilities';
import { hasSendableInput } from '@/utilities/composer-send.utility';

export function useCostEnsemblePage(): UseCostEnsemblePageReturn {
  const { t } = useTranslation();
  const [content, setContent] = useState('');
  const [selectedModel, setSelectedModel] = useState<AdvancedModuleModelSelection>(null);
  const composer = useOrchestrationComposer(
    false,
    { value: content, onValueChange: setContent },
    selectedModel,
  );

  const { send, result, isPending, isError } = useSendCostEnsemble();

  const threadId = result?.threadId ?? null;
  const {
    costEnsembleResult,
    isPolling,
    isCostEnsembleReady,
    isCostEnsembleError,
    handleViewInThread,
  } = useCostEnsemblePoll(threadId);

  // The SSE stream is only useful while the request is in-flight or still
  // streaming sub-stages. We turn it off as soon as the result lands or
  // the run fails so the connection drops cleanly.
  const isRunning = isPending || (isPolling && !isCostEnsembleReady && !isCostEnsembleError);
  const { stages, narration } = useOrchestrationStages(threadId, isRunning);

  const trimmedContent = content.trim();
  const meetsMinLength = hasSendableInput(
    trimmedContent,
    composer.selectedFileIds.length,
    COST_ENSEMBLE_CONTENT_MIN_LENGTH,
  );
  const hasSelectedModel = selectedModel !== null;
  // `canSend` is the legacy/internal gate used by handleSend itself. The
  // shell uses `canSubmit` and adds its own `isPending` check.
  const canSend = meetsMinLength && hasSelectedModel && !isPending && !isPolling;
  const canSubmit = meetsMinLength && hasSelectedModel;
  const hasProgress = stages.length > 0;

  const handleSend = useCallback((): void => {
    if (!canSend) {
      return;
    }
    // Deep research asks first (warnings, the price); the draft stays until the send goes out.
    composer.guardedSend(
      (deepResearchExtra) => {
        send({
          content: trimmedContent,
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
  }, [canSend, send, trimmedContent, selectedModel, composer]);

  return {
    threadId,
    t,
    content,
    setContent,
    selectedModel,
    setSelectedModel,
    handleSend,
    canSend,
    canSubmit,
    isPending,
    isError,
    costEnsembleResult,
    isPolling,
    isCostEnsembleReady,
    isCostEnsembleError,
    handleViewInThread,
    stages,
    narration,
    hasProgress,
    isRunning,
    composer,
  };
}
