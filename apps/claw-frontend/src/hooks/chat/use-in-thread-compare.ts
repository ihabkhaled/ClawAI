import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { MAX_PARALLEL_MODELS, MIN_PARALLEL_MODELS } from '@/constants';
import { DEFAULT_RESEARCH_OPTIONS } from '@/constants/research.constants';
import { ResearchMode } from '@/enums';
import { useComposerAttachmentSurface } from '@/hooks/chat/use-composer-attachment-surface';
import { useJudgeModelOptions } from '@/hooks/chat/use-judge-model-options';
import { usePluginMentionSelection } from '@/hooks/chat/use-plugin-mention-selection';
import { useComposerAttachments } from '@/hooks/files/use-composer-attachments';
import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useDeepResearchSurfaceSend } from '@/hooks/research/use-deep-research-surface-send';
import { useResearchProviders } from '@/hooks/research/use-research-providers';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  ParallelModelTarget,
  ParallelRequest,
  ResearchOptions,
  UseInThreadCompareParams,
  UseInThreadCompareReturn,
} from '@/types';
import { logger, showToast } from '@/utilities';
import { hasSendableInput } from '@/utilities/composer-send.utility';

export function useInThreadCompare({
  threadId,
  initialJudgeEnabled = false,
  initialJudgeModel = null,
  isOpen = false,
  onSendSuccess,
}: UseInThreadCompareParams): UseInThreadCompareReturn {
  const [selectedModels, setSelectedModels] = useState<ParallelModelTarget[]>([]);
  const [prompt, setPrompt] = useState('');
  // The `@` plugin picker's chips; sent as `pluginRefs`, so a mention reaches every lane.
  const pluginMentions = usePluginMentionSelection({ value: prompt, onValueChange: setPrompt });
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { options: judgeModelOptions, isLoading: isJudgeModelOptionsLoading } =
    useJudgeModelOptions();
  const [judgeEnabled, setJudgeEnabled] = useState(initialJudgeEnabled);
  const [judgeModel, setJudgeModel] = useState<string | null>(initialJudgeModel);
  const [criticEnabled, setCriticEnabled] = useState(false);
  const [criticModel, setCriticModel] = useState<string | null>(null);
  // AUTO, not NONE — the same default chat and the nine labs already use.
  const [research, setResearch] = useState<ResearchOptions>(DEFAULT_RESEARCH_OPTIONS);
  const researchProviderQuery = useResearchProviders();
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const attachments = useComposerAttachments({
    selectedFileIds,
    onChange: setSelectedFileIds,
  });
  const { ingestFiles, isUploading, hasFailedUpload, refuseSendForFailedUpload } = attachments;

  const { reportSendError } = useDeepResearchHandover();
  // The guard checks every lane: the first one and the others.
  const otherModels = useMemo(() => selectedModels.slice(1), [selectedModels]);
  const { deepResearchGate, guardedSend } = useDeepResearchSurfaceSend({
    selectedModel: selectedModels[0] ?? null,
    moreModels: otherModels,
    research,
    onFocusRedacted: (focus) => setResearch((current) => ({ ...current, focus })),
  });

  const mutation = useMutation({
    mutationFn: (data: ParallelRequest) => {
      logger.info({
        component: 'in-thread-compare',
        action: 'compare-start',
        message: 'Starting in-thread compare',
      });
      return chatRepository.sendParallel(data);
    },
    onSuccess: async (answer) => {
      // A Deep research start: the job, the user message and its card are in this thread already, and the
      // lanes answer when the sources are ready. The composer empties only now, so a refusal kept the draft.
      if (answer.deepResearch === true || answer.fileAnswer === true) {
        setPrompt('');
        pluginMentions.clear();
        setResearch(DEFAULT_RESEARCH_OPTIONS);
      }
      // A file answer is already in the thread: nothing is being processed.
      if (answer.fileAnswer !== true) {
        showToast.success({
          title: t('compare.title'),
          description: t('compare.modelsProcessing'),
        });
      }
      setSelectedFileIds([]);
      await queryClient.invalidateQueries({ queryKey: queryKeys.threads.all });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.threads.messagesInfinite(threadId),
      });
      // Close the panel so the thread — now streaming the parallel
      // responses — is visible immediately instead of hidden behind it.
      onSendSuccess?.();
    },
    onError: (error: Error) => {
      logger.error({
        component: 'in-thread-compare',
        action: 'compare-error',
        message: error.message,
      });
      reportSendError(error, t('compare.compareFailed'));
    },
  });

  useEffect(() => {
    setJudgeEnabled(initialJudgeEnabled);
    setJudgeModel(initialJudgeModel);
  }, [initialJudgeEnabled, initialJudgeModel]);

  // Panel visibility is owned by the caller (see useThreadDetailPage), not
  // this hook. Reset the file selection on each fresh open so a stale
  // selection from a previous session never survives into the next one.
  useEffect(() => {
    if (isOpen) {
      setSelectedFileIds([]);
    }
  }, [isOpen]);

  const handleToggleModel = useCallback((provider: string, model: string, checked: boolean) => {
    setSelectedModels((prev) => {
      if (checked) {
        return prev.length >= MAX_PARALLEL_MODELS ? prev : [...prev, { provider, model }];
      }
      return prev.filter((m) => m.provider !== provider || m.model !== model);
    });
  }, []);

  // Never while a file is still uploading, or it would go out without it.
  // The server refuses a critic with no model.
  const canSend =
    selectedModels.length >= MIN_PARALLEL_MODELS &&
    !(judgeEnabled && criticEnabled && criticModel === null) &&
    !mutation.isPending &&
    !isUploading;

  // The same tray + chip strip as the chat composer: per-file state, Stop
  // processing for a video, cancel for a file still uploading.
  const { attachmentTray, attachmentChips } = useComposerAttachmentSurface({
    selectedFileIds,
    onSelectedFileIdsChange: setSelectedFileIds,
    attachments,
    disabled: mutation.isPending,
  });

  const handleCompare = useCallback(
    (promptValue: string) => {
      // Words or files — an attachment alone is a complete request.
      if (!canSend || !hasSendableInput(promptValue, selectedFileIds.length)) {
        return;
      }
      if (refuseSendForFailedUpload()) {
        return;
      }
      // Deep research asks first (warnings, the price); the draft stays until the send goes out.
      guardedSend(
        (deepResearchExtra) => {
          mutation.mutate({
            threadId,
            content: promptValue.trim(),
            models: selectedModels,
            judgeEnabled,
            judgeModel,
            ...(judgeEnabled && criticEnabled ? { criticEnabled: true, criticModel } : {}),
            ...(research.mode === ResearchMode.NONE
              ? {}
              : {
                  researchMode: research.mode,
                  ...(research.providerId === undefined
                    ? {}
                    : { researchProviderId: research.providerId }),
                }),
            ...(selectedFileIds.length > 0 ? { fileIds: selectedFileIds } : {}),
            ...pluginMentions.payload,
            ...deepResearchExtra,
          });
        },
        { topic: promptValue.trim(), onRedacted: (text) => setPrompt(text.topic) },
      );
    },
    [
      canSend,
      guardedSend,
      mutation,
      threadId,
      selectedModels,
      judgeEnabled,
      judgeModel,
      criticEnabled,
      criticModel,
      research,
      selectedFileIds,
      pluginMentions.payload,
      refuseSendForFailedUpload,
    ],
  );

  // Wrapper around handleCompare that uses the controlled prompt state. The
  // RichPromptTextarea's Enter handler + the Send button both call this so
  // there is a single source of truth for "send the current prompt".
  const handleSend = useCallback(() => {
    if (!canSend || !hasSendableInput(prompt, selectedFileIds.length)) {
      return;
    }
    handleCompare(prompt);
    // Refused for a failed file: the draft stays.
    if (hasFailedUpload) {
      return;
    }
    // A Deep research send empties the composer when the job is accepted (see the mutation), not now.
    if (research.mode !== ResearchMode.DEEP) {
      setPrompt('');
      pluginMentions.clear();
    }
  }, [
    canSend,
    prompt,
    handleCompare,
    selectedFileIds,
    pluginMentions,
    research.mode,
    hasFailedUpload,
  ]);

  return {
    selectedModels,
    handleToggleModel,
    prompt,
    setPrompt,
    handleSend,
    handleCompare,
    isPending: mutation.isPending,
    isError: mutation.isError,
    canSend,
    judgeEnabled,
    setJudgeEnabled,
    judgeModel,
    setJudgeModel,
    judgeModelOptions,
    isJudgeModelOptionsLoading,
    criticEnabled,
    setCriticEnabled,
    criticModel,
    setCriticModel,
    research,
    setResearch,
    researchProviders: researchProviderQuery.providers,
    isResearchProvidersLoading: researchProviderQuery.isLoading,
    selectedFileIds,
    setSelectedFileIds,
    ingestFiles,
    isUploading,
    attachmentTray,
    attachmentChips,
    pluginMentions,
    deepResearchGate,
  };
}
