import { useCallback, useState } from 'react';

import { MAX_CHAIN_STEPS, MIN_CHAIN_STEPS } from '@/constants';
import { MAX_ADDITIONAL_CHAIN_STEPS } from '@/constants/escalation-chain.constants';
import { useEscalationPoll } from '@/hooks/chat/use-escalation-poll';
import { useOrchestrationComposer } from '@/hooks/chat/use-orchestration-composer';
import { useOrchestrationStages } from '@/hooks/chat/use-orchestration-stages';
import { useSendEscalationChain } from '@/hooks/chat/use-send-escalation-chain';
import { useTranslation } from '@/lib/i18n';
import type {
  AdvancedModuleModelSelection,
  EscalationChainStep,
  UseEscalationPageReturn,
} from '@/types';
import { hasSendableInput } from '@/utilities/composer-send.utility';
import { uniqueChainSteps } from '@/utilities/escalation.utility';

export function useEscalationPage(): UseEscalationPageReturn {
  const { t } = useTranslation();
  const [selectedModel, setSelectedModel] = useState<AdvancedModuleModelSelection>(null);
  const [additionalChainModels, setAdditionalChainModels] = useState<EscalationChainStep[]>([]);
  const [prompt, setPrompt] = useState('');
  const composer = useOrchestrationComposer(
    false,
    { value: prompt, onValueChange: setPrompt },
    selectedModel,
    additionalChainModels,
  );
  const { send, result, isPending, isError } = useSendEscalationChain();

  const threadId = result?.threadId ?? null;
  const { synthesisMessage, isPolling, isSynthesisReady, isEscalationError, handleViewInThread } =
    useEscalationPoll(threadId);

  // Subscribe to chat-service SSE for the current thread and project
  // orchestration_stage events into the shared OrchestrationStage[] shape
  // consumed by <OrchestrationPageShell>. Active while the mutation is
  // in flight OR the poll has not yet seen the synthesis row.
  const isStreamActive = isPending || (isPolling && !isSynthesisReady);
  const {
    stages,
    errorMessage: streamErrorMessage,
    narration,
  } = useOrchestrationStages(threadId, isStreamActive);

  // Resolve a user-visible error message, same precedence as the other
  // orchestration labs: a live SSE ERROR event first (most specific), then
  // the initial mutation failure, then a poll-detected terminal error
  // (backend wrote an error-tagged message with no SSE frame reaching this
  // page, e.g. after a reload). Previously this page dropped ALL of these —
  // only a bare "failed" toast from the initial POST ever surfaced, and
  // nothing here ever unblocked once `isPolling` got stuck (see
  // use-escalation-poll.ts fix).
  let errorMessage: string | null = null;
  if (streamErrorMessage !== null) {
    errorMessage = streamErrorMessage;
  } else if (isError) {
    errorMessage = t('escalation.sendFailed');
  } else if (isEscalationError) {
    errorMessage = t('escalation.sendFailed');
  }

  // A step that repeats step 1 (or an earlier step) is left out: the server refuses a duplicate, and
  // the run would only show "failed to start" without naming it.
  const fullChainModels = uniqueChainSteps(selectedModel, additionalChainModels);

  // The PRIMARY model is step 1 of the chain (picked in the shell's
  // single-model select). additionalChainModels are subsequent escalation
  // steps. Combined length must satisfy BE bounds [MIN_CHAIN_STEPS, MAX_CHAIN_STEPS].
  const totalChainLength = fullChainModels.length;

  // Surface validation copy in the chain-builder column. We show the
  // min-steps warning only after the user has picked the primary model
  // (so the empty state doesn't immediately yell at first paint).
  let selectionError: string | null = null;
  if (selectedModel !== null && totalChainLength < MIN_CHAIN_STEPS) {
    selectionError = t('escalation.minSteps', { min: MIN_CHAIN_STEPS });
  } else if (totalChainLength > MAX_CHAIN_STEPS) {
    selectionError = t('escalation.maxSteps', { max: MAX_CHAIN_STEPS });
  }

  const canSubmit =
    selectedModel !== null &&
    hasSendableInput(prompt, composer.selectedFileIds.length) &&
    totalChainLength >= MIN_CHAIN_STEPS &&
    totalChainLength <= MAX_CHAIN_STEPS &&
    !isPending &&
    !isPolling;

  const handleAddModel = useCallback((provider: string, model: string): void => {
    setAdditionalChainModels((prev) => {
      if (prev.length >= MAX_ADDITIONAL_CHAIN_STEPS) {
        return prev;
      }
      return [...prev, { provider, model }];
    });
  }, []);

  const handleRemoveModel = useCallback((index: number): void => {
    setAdditionalChainModels((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleMoveUp = useCallback((index: number): void => {
    if (index === 0) {
      return;
    }
    setAdditionalChainModels((prev) => {
      const next = [...prev];
      const above = next[index - 1];
      const current = next[index];
      if (!above || !current) {
        return prev;
      }
      next[index - 1] = current;
      next[index] = above;
      return next;
    });
  }, []);

  const handleMoveDown = useCallback((index: number): void => {
    setAdditionalChainModels((prev) => {
      if (index >= prev.length - 1) {
        return prev;
      }
      const next = [...prev];
      const below = next[index + 1];
      const current = next[index];
      if (!below || !current) {
        return prev;
      }
      next[index + 1] = current;
      next[index] = below;
      return next;
    });
  }, []);

  const handleSend = useCallback((): void => {
    if (!canSubmit || selectedModel === null) {
      return;
    }
    // Escalation is the one lab whose DTO carries research PER STEP rather
    // than at the top level, so the single chosen mode is fanned into every
    // tier. That is what the backend already reads: chat-messages.service.ts
    // scans `chain` for the first non-NONE `researchMode`, gates on it once,
    // and hands it to the manager, which enriches once for the whole chain.
    // Spreading an empty object when the mode is NONE keeps every step
    // exactly as it was before.
    //
    // Deep research is ONE job for the whole run, so it rides the same way (the mode on every step) and its
    // request id and paid confirmation sit once on the request, never per step. It asks first (warnings, the
    // price); the draft stays until the send goes out.
    const fullChain: EscalationChainStep[] = fullChainModels.map((step) => ({
      ...step,
      ...composer.researchPayload,
    }));
    composer.guardedSend(
      (deepResearchExtra) => {
        send({
          content: prompt.trim(),
          chain: fullChain,
          ...(composer.selectedFileIds.length > 0 ? { fileIds: composer.selectedFileIds } : {}),
          ...composer.contextPackPayload,
          ...deepResearchExtra,
        });
        composer.clear();
      },
      { topic: prompt.trim(), onRedacted: (text) => setPrompt(text.topic) },
    );
  }, [canSubmit, send, prompt, selectedModel, fullChainModels, composer]);

  return {
    threadId,
    t,
    selectedModel,
    setSelectedModel,
    additionalChainModels,
    prompt,
    setPrompt,
    handleAddModel,
    handleRemoveModel,
    handleMoveUp,
    handleMoveDown,
    handleSend,
    isPending,
    isError,
    canSubmit,
    selectionError,
    stages,
    narration,
    synthesisMessage,
    isPolling,
    isSynthesisReady,
    handleViewInThread,
    errorMessage,
    composer,
  };
}
