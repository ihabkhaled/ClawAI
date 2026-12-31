import { useCallback } from 'react';

import { type MessageFeedback, RoutingMode } from '@/enums';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import { useQuoteDraftStore } from '@/stores/quote-draft.store';
import type {
  ModelSelection,
  RegenerateMessageRequest,
  ResearchOptions,
  UseThreadDataControllerParams,
  UseThreadDataControllerReturn,
  UseVirtualizedMessagesControllerParams,
} from '@/types';
import type { PluginRefPayload } from '@/types/plugin-mention.types';
import type { QuestionAnswersRequest } from '@/types/question-set.types';
import { logger, toQuoteRequest } from '@/utilities';
import {
  resolveChatLimitNotice,
  resolveChatLimitNoticeFromCode,
  resolveExhaustedQuotaNotice,
} from '@/utilities/chat-limit-notice.utility';
import { deepFocusOf } from '@/utilities/deep-research-chat.utility';
import { researchScopeOf } from '@/utilities/deep-research.utility';
import { isThreadMissingError } from '@/utilities/thread-missing.utility';

import { useCancelStream } from './use-cancel-stream';
import { useDeleteThread } from './use-delete-thread';
import { useMessageFeedback } from './use-message-feedback';
import { useRegenerateMessage } from './use-regenerate-message';
import { useSendMessage } from './use-send-message';
import { useThreadDetail } from './use-thread-detail';
import { useThreadSettings } from './use-thread-settings';
import { useVirtualizedMessagesController } from './use-virtualized-messages-controller';

// Data + interaction layer for the thread-detail page. Owns thread fetch,
// settings, send/delete/regenerate/feedback, and the virtualized-messages
// controller. Page-level glue (params/i18n/title-editing/composer-resize/
// plan-features/in-thread compare) lives in use-thread-detail-page.ts.
export const useThreadDataController = ({
  threadId,
  t,
  onSettingsSaved,
}: UseThreadDataControllerParams): UseThreadDataControllerReturn => {
  const detail = useThreadDetail(threadId);
  const { cancel: cancelStream, isCancelling: isCancellingStream } = useCancelStream(threadId);
  const {
    sendMessage,
    isPending: isSending,
    errorMessage: sendError,
    error: sendErrorObject,
  } = useSendMessage(threadId, detail.startWaitingForResponse, detail.stopWaitingForResponse);
  // A limit refusal becomes a line in the transcript instead of a toast that
  // fades; everything else stays a toast, because a provider outage is not a
  // standing fact about this conversation.
  // On ARRIVAL, not only after a refused send. Somebody whose allowance ran
  // out an hour ago used to open the thread to an ordinary composer, write a
  // paragraph, and discover the wall only on submit. A live refusal still
  // wins, because it is about the message they just tried to send.
  const { entitlements } = useEntitlements();
  // A credit refusal comes over SSE (the send was accepted), so the stream's
  // error code is the second source, ahead of the standing quota notice.
  const limitNotice =
    resolveChatLimitNotice(sendErrorObject) ??
    resolveChatLimitNoticeFromCode(detail.streamErrorCode) ??
    resolveExhaustedQuotaNotice(entitlements?.quota);
  const { deleteThread, isPending: isDeleting } = useDeleteThread();
  const { setFeedback } = useMessageFeedback(threadId);
  const { regenerate } = useRegenerateMessage(threadId, detail.startWaitingForResponse);
  const threadSettings = useThreadSettings(detail.thread, onSettingsSaved);

  const handleSend = useCallback(
    (
      content: string,
      modelSelection?: ModelSelection,
      fileIds?: string[],
      research?: ResearchOptions,
      maskFileId?: string,
      pluginRefs?: PluginRefPayload[],
    ): void => {
      logger.info({
        component: 'chat',
        action: 'user-send',
        message: 'User sending message',
        details: {
          threadId,
          contentLength: content.length,
          hasModel: !!modelSelection,
          fileCount: fileIds?.length ?? 0,
          researchMode: research?.mode ?? 'OFF',
          hasMask: maskFileId !== undefined,
          pluginCount: pluginRefs?.length ?? 0,
        },
      });
      detail.startWaitingForResponse();
      sendMessage({
        threadId,
        content,
        ...(modelSelection
          ? {
              routingMode: RoutingMode.MANUAL_MODEL,
              provider: modelSelection.provider,
              model: modelSelection.model,
              modelDisplayName: modelSelection.displayName,
            }
          : {}),
        ...(fileIds && fileIds.length > 0 ? { fileIds } : {}),
        ...(fileIds && fileIds.length > 0 && maskFileId !== undefined ? { maskFileId } : {}),
        ...(pluginRefs && pluginRefs.length > 0 ? { pluginRefs } : {}),
        ...toQuoteRequest(useQuoteDraftStore.getState().byThread[threadId]),
        ...(research && research.mode !== ResearchMode.NONE
          ? {
              researchMode: research.mode,
              ...(research.providerId !== undefined
                ? { researchProviderId: research.providerId }
                : {}),
              ...(research.confirmedPaid === true
                ? {
                    confirmedPaid: true,
                    ...(research.confirmedPriceMicroUsd !== undefined
                      ? { confirmedPriceMicroUsd: research.confirmedPriceMicroUsd }
                      : {}),
                    ...(research.budgetMicroUsd !== undefined
                      ? { budgetMicroUsd: research.budgetMicroUsd }
                      : {}),
                    ...(research.deepResearchOptions !== undefined
                      ? { deepResearchOptions: research.deepResearchOptions }
                      : {}),
                  }
                : {}),
              ...(research.clientRequestId !== undefined
                ? { clientRequestId: research.clientRequestId }
                : {}),
              ...(research.mode === ResearchMode.DEEP && deepFocusOf(research) !== undefined
                ? { focus: deepFocusOf(research) }
                : {}),
              ...(research.mode === ResearchMode.DEEP ? researchScopeOf(research) : {}),
              ...(research.mode === ResearchMode.DEEP && research.smallerReport === true
                ? { smallerReport: true }
                : {}),
              ...(research.disclosureConsent === undefined
                ? {}
                : { disclosureConsent: research.disclosureConsent }),
            }
          : {}),
      });
    },
    [threadId, sendMessage, detail],
  );

  // The answers of the questions panel go out as the next message, on the model the composer shows.
  const handleAnswerQuestions = useCallback(
    (questionAnswers: QuestionAnswersRequest): void => {
      const selected = threadSettings.selectedModel;
      detail.startWaitingForResponse();
      sendMessage({
        threadId,
        content: '',
        questionAnswers,
        ...(selected
          ? {
              routingMode: RoutingMode.MANUAL_MODEL,
              provider: selected.provider,
              model: selected.model,
              modelDisplayName: selected.displayName,
            }
          : {}),
        ...toQuoteRequest(useQuoteDraftStore.getState().byThread[threadId]),
      });
    },
    [threadId, sendMessage, detail, threadSettings.selectedModel],
  );

  const handleRegenerate = useCallback(
    (messageId: string, choice?: RegenerateMessageRequest): void => {
      logger.info({
        component: 'chat',
        action: 'user-regenerate',
        message: 'User regenerating message',
        details: { threadId, messageId },
      });
      regenerate(messageId, choice);
    },
    [regenerate, threadId],
  );

  const handleFeedback = useCallback(
    (messageId: string, feedback: MessageFeedback | null): void => {
      setFeedback({ messageId, feedback });
    },
    [setFeedback],
  );

  const handleDelete = useCallback((): void => {
    logger.info({
      component: 'chat',
      action: 'user-delete-thread',
      message: 'User deleting thread',
      details: { threadId },
    });
    deleteThread(threadId);
  }, [threadId, deleteThread]);

  const virtualizedParams: UseVirtualizedMessagesControllerParams = {
    conversationId: threadId,
    limitNotice,
    messages: detail.messages,
    isLoading: detail.isLoadingThread || detail.isLoadingMessages,
    isFetchingPreviousPage: detail.virtualizedMessages.isFetchingPreviousPage,
    hasPreviousPage: detail.virtualizedMessages.hasPreviousPage,
    firstItemIndex: detail.virtualizedMessages.firstItemIndex,
    isWaitingForResponse: detail.isWaitingForResponse,
    fallbackAttempts: detail.fallbackAttempts,
    // The limit line carries the explanation, so the generic error banner is
    // suppressed for that case rather than saying the same thing twice.
    streamError: limitNotice === null ? (sendError ?? detail.streamError) : detail.streamError,
    judgeEvaluating: detail.judgeEvaluating,
    executingModel: detail.executingModel,
    judgeModel: detail.judgeModel,
    progressStages: detail.progressStages,
    narration: detail.narration,
    answerSegments: detail.answerSegments,
    currentStageLabel: detail.currentStageLabel,
    streamLive: detail.streamLive,
    onCancelStream: cancelStream,
    isCancellingStream,
    onStartReached: detail.virtualizedMessages.fetchPreviousPage,
    onFeedback: handleFeedback,
    onRegenerate: handleRegenerate,
    // Editing a prompt re-runs the thread from it, so it has to arm the waiting
    // state exactly as sending and regenerating do. Nothing else observes that
    // a run started, and without it the page neither subscribes nor polls.
    onRerunStarted: detail.startWaitingForResponse,
    loadingLabel: t('chat.loadingMessages'),
    emptyLabel: t('chat.noMessagesYet'),
    jumpToLatestLabelKey: 'chat.jumpToLatest',
    t,
  };
  const virtualizedMessagesProps = useVirtualizedMessagesController(virtualizedParams);

  return {
    thread: detail.thread,
    isThreadMissing: isThreadMissingError(detail.error),
    messages: detail.messages,
    isLoadingThread: detail.isLoadingThread,
    isLoadingMessages: detail.isLoadingMessages,
    isWaitingForResponse: detail.isWaitingForResponse,
    // Surfaced so the shell can say a dead stream is dead instead of leaving it
    // to look like a slow answer.
    connectionHealth: detail.connectionHealth,
    fallbackAttempts: detail.fallbackAttempts,
    streamError: sendError ?? detail.streamError,
    judgeEvaluating: detail.judgeEvaluating,
    executingModel: detail.executingModel,
    judgeModel: detail.judgeModel,
    progressStages: detail.progressStages,
    narration: detail.narration,
    currentStageLabel: detail.currentStageLabel,
    streamLive: detail.streamLive,
    cancelStream,
    isCancellingStream,
    isSending,
    isDeleting,
    virtualizedMessages: detail.virtualizedMessages,
    virtualizedMessagesProps,
    threadSettings,
    handleSend,
    handleAnswerQuestions,
    handleDelete,
    handleFeedback,
    handleRegenerate,
  };
};
