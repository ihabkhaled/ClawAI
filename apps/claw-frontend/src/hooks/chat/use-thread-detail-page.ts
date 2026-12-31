'use client';

import { ProductFeature } from '@claw/shared-types';
import { useParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { ROUTES } from '@/constants';
import { MEDIA_QUERY_SM_UP } from '@/constants/media-query.constants';
import { ActiveThreadPanel, PlanFeature } from '@/enums';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useEditableTitle } from '@/hooks/chat/use-editable-title';
import { useInThreadCompare } from '@/hooks/chat/use-in-thread-compare';
import { useThreadDataController } from '@/hooks/chat/use-thread-data-controller';
import { useThreadLocalScope } from '@/hooks/chat/use-thread-local-scope';
import { useShareChatController } from '@/hooks/chat-shares/use-share-chat-controller';
import { useToggle } from '@/hooks/common/use-toggle';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useMediaQuery } from '@/hooks/ui/use-media-query';
import { useTranslation } from '@/lib/i18n/use-translation';
import type {
  ChatThreadHeaderMenuProps,
  ChatThreadShellProps,
  UseThreadDetailPageReturn,
} from '@/types';
import { collectUserMessageHistory } from '@/utilities';
import { findOpenQuestionSet } from '@/utilities/question-set.utility';

import { useExportThread } from './use-export-thread';
import { useInThreadSearch } from './use-in-thread-search';
import { useJumpToMessage } from './use-jump-to-message';
import { useSelectionQuote } from './use-selection-quote';
import { useThreadLineageBar } from './use-thread-lineage-bar';

// Page-bootstrap controller for /chat/[threadId]. The .tsx may call EXACTLY
// ONE hook (this one). Composes useParams + useTranslation + the data
// controller + four small UI hooks and returns a single shell-props bag.
export const useThreadDetailPage = (): UseThreadDetailPageReturn => {
  const params = useParams<{ threadId: string }>();
  const threadId = params.threadId ?? '';
  const { t } = useTranslation();
  // Single source of truth for which of the three header dialogs (Compare
  // Models / Judge & Referee / Thread Settings) is open. Declared before the
  // hooks below so their close callbacks can reference it.
  const [activePanel, setActivePanel] = useState<ActiveThreadPanel | null>(null);
  const closePanel = useCallback((): void => {
    setActivePanel(null);
  }, []);
  const togglePanel = useCallback((panel: ActiveThreadPanel): void => {
    setActivePanel((prev) => (prev === panel ? null : panel));
  }, []);
  // Dialog primitives call onOpenChange(false) on close (X / Escape / overlay
  // click); they never call it with true since we drive `open` externally.
  const handleDialogOpenChange = useCallback(
    (open: boolean): void => {
      if (!open) {
        closePanel();
      }
    },
    [closePanel],
  );

  const data = useThreadDataController({ threadId, t, onSettingsSaved: closePanel });
  const editableTitle = useEditableTitle(threadId, data.thread?.title ?? undefined);
  const planFeatures = usePlanFeatures();
  const localScope = useThreadLocalScope(data.thread?.routingMode);
  // Resolved once, here, rather than by rendering both sets of controls and
  // hiding one with a Tailwind prefix: the row buttons and the menu items are
  // different components, and mounting both would double every dialog behind
  // them. See rules/40-chat-surface-layout-and-composer.md.
  const showInlineActions = useMediaQuery(MEDIA_QUERY_SM_UP);
  const compare = useInThreadCompare({
    threadId,
    initialJudgeEnabled: data.threadSettings.judgeEnabled,
    initialJudgeModel: data.threadSettings.judgeModel,
    isOpen: activePanel === ActiveThreadPanel.COMPARE,
    onSendSuccess: closePanel,
  });

  const canCompare = planFeatures.has(PlanFeature.ALLOW_COMPARE_MODE);
  const canJudge = planFeatures.has(PlanFeature.ALLOW_JUDGE_MODE);
  const canResearch = planFeatures.has(PlanFeature.ALLOW_RESEARCH_MODE);
  const canCritic = planFeatures.has(PlanFeature.ALLOW_CRITIC_REVIEW);
  const title = data.thread?.title ?? t('chat.untitled');
  const deleteConfirm = useToggle(false);
  const threadCreate = useToggle(false);
  const threadAccess = useFeatureAccess(ProductFeature.THREAD_GENERATION);
  const threadUpgrade = useToggle(false);
  const share = useShareChatController(threadId.length > 0 ? threadId : null);
  const exportThread = useExportThread(threadId, title, data.messages);
  const search = useInThreadSearch(threadId);
  const lineageBarProps = useThreadLineageBar(threadId);
  const selectionQuoteProps = useSelectionQuote(threadId);
  const { jumpToMessage } = useJumpToMessage(data.virtualizedMessagesProps.handleJumpToMessage);
  // What ArrowUp pulls back into an empty composer. Derived from the messages
  // already in cache — no extra query — and memoised so the composer's props
  // bag does not churn on every unrelated render of this page.
  // The user's own past messages, most recent first, for ArrowUp/ArrowDown.
  const recallHistory = useMemo(() => collectUserMessageHistory(data.messages), [data.messages]);
  const openQuestionSet = useMemo(() => findOpenQuestionSet(data.messages), [data.messages]);

  // Built once and handed to two places: the header renders it below `sm`
  // (where it carries every action), and the side rail renders it from `sm` up
  // (where it carries only the once-per-thread three, because the other four
  // are the buttons above it). `collapsePrimaryActions` is the switch, and it
  // is derived from the same media query that decides which of the two hosts
  // exists — so the menu can never disagree with its host about what it holds.
  const headerMenuProps: ChatThreadHeaderMenuProps = {
    menuLabel: t('chat.moreActions'),
    collapsePrimaryActions: !showInlineActions,
    canCompare,
    compareLabel: t('compare.title'),
    onCompare: () => togglePanel(ActiveThreadPanel.COMPARE),
    canUseQualityControls: canJudge || canCritic,
    qualityLabel: t('chat.judgeReferee'),
    onQuality: () => togglePanel(ActiveThreadPanel.QUALITY),
    searchLabel: t('chat.search.action'),
    onSearch: search.isOpen ? search.close : search.open,
    shareLabel: share.buttonProps.label,
    onShare: share.buttonProps.onClick,
    exportLabel: t('chat.export.action'),
    onExport: exportThread.exportThread,
    canExport: exportThread.canExport,
    showTurnIntoThread: threadAccess.isListed,
    isTurnIntoThreadLocked: threadAccess.isLocked,
    turnIntoThreadLockedHint: t('featureAccess.locked.navHint'),
    turnIntoThreadLabel: t('chat.threadTurnIntoThread'),
    onTurnIntoThread: threadAccess.isLocked ? threadUpgrade.open : threadCreate.open,
    settingsLabel: t('chat.threadSettings'),
    onOpenSettings: () => togglePanel(ActiveThreadPanel.SETTINGS),
    deleteLabel: t('common.delete'),
    onDelete: deleteConfirm.open,
    isDeleting: data.isDeleting,
  };

  const shellProps: ChatThreadShellProps = {
    threadId,
    contextSaveProposalProps: {
      threadId,
      messages: data.messages,
      isReady: !data.isLoadingThread && !data.isLoadingMessages,
      isFetching: data.virtualizedMessages.isFetching,
    },
    isLoadingPlaceholder: !threadId,
    loadingLabel: t('chat.loadingThread'),
    isThreadMissing: data.isThreadMissing,
    threadMissingTitle: t('chat.threadMissingTitle'),
    threadMissingDescription: t('chat.threadMissingDescription'),
    title,
    thread: data.thread,
    lineageBarProps,
    selectionQuoteProps,
    connectionHealth: data.connectionHealth,
    onExportThread: exportThread.exportThread,
    canExportThread: exportThread.canExport,
    exportThreadLabel: t('chat.export.action'),
    threadListDrawerLabel: t('chat.threadListDrawer'),
    search,
    searchLabel: t('chat.search.action'),
    editableTitle,
    canCompare,
    compareToggleOpen: () => togglePanel(ActiveThreadPanel.COMPARE),
    compareIsOpen: activePanel === ActiveThreadPanel.COMPARE,
    compareOnOpenChange: handleDialogOpenChange,
    threadSettingsOpen: activePanel === ActiveThreadPanel.SETTINGS,
    threadSettingsToggleOpen: () => togglePanel(ActiveThreadPanel.SETTINGS),
    threadSettingsOnOpenChange: handleDialogOpenChange,
    isDeleting: data.isDeleting,
    handleDelete: data.handleDelete,
    deleteConfirmOpen: deleteConfirm.isOpen,
    openDeleteConfirm: deleteConfirm.open,
    setDeleteConfirmOpen: (open: boolean): void => {
      if (open) {
        deleteConfirm.open();
      } else {
        deleteConfirm.close();
      }
    },
    deleteConfirmTitle: t('chat.deleteThread'),
    deleteConfirmDescription: t('chat.deleteThreadConfirm'),
    cancelLabel: t('common.cancel'),
    backToThreadsHref: ROUTES.CHAT,
    backToThreadsLabel: t('chat.backToThreads'),
    threadSettingsLabel: t('chat.threadSettings'),
    deleteLabel: t('common.delete'),
    compareLabel: t('compare.title'),
    canUseQualityControls: canJudge || canCritic,
    qualityControlsOpen: activePanel === ActiveThreadPanel.QUALITY,
    qualityControlsToggleOpen: () => togglePanel(ActiveThreadPanel.QUALITY),
    qualityControlsOnOpenChange: handleDialogOpenChange,
    qualityControlsLabel: t('chat.judgeReferee'),
    shareButtonProps: share.buttonProps,
    shareDialogProps: share.dialogProps,
    threadUpgradeDialogProps: {
      open: threadUpgrade.isOpen,
      onOpenChange: (open: boolean): void => (open ? threadUpgrade.open() : threadUpgrade.close()),
      feature: ProductFeature.THREAD_GENERATION,
      t,
    },
    threadCreateDialogProps: {
      open: threadCreate.isOpen,
      onOpenChange: (open: boolean): void => {
        if (open) {
          threadCreate.open();
        } else {
          threadCreate.close();
        }
      },
      threadId,
      threadTitle: title,
    },
    inThreadComparePanelProps: {
      threadId,
      open: activePanel === ActiveThreadPanel.COMPARE,
      onOpenChange: handleDialogOpenChange,
      selectedModels: compare.selectedModels,
      onToggleModel: compare.handleToggleModel,
      prompt: compare.prompt,
      onPromptChange: compare.setPrompt,
      onSend: compare.handleSend,
      deepResearchGate: compare.deepResearchGate,
      isPending: compare.isPending,
      canSend: compare.canSend,
      judgeEnabled: compare.judgeEnabled,
      onJudgeEnabledChange: compare.setJudgeEnabled,
      judgeModel: compare.judgeModel,
      onJudgeModelChange: compare.setJudgeModel,
      judgeModelOptions: localScope.judgeOptions(compare.judgeModelOptions),
      localOnly: localScope.isLocalOnly,
      judgeModelOptionsLoading: compare.isJudgeModelOptionsLoading,
      criticEnabled: compare.criticEnabled,
      onCriticEnabledChange: compare.setCriticEnabled,
      criticModel: compare.criticModel,
      onCriticModelChange: compare.setCriticModel,
      research: compare.research,
      onResearchChange: compare.setResearch,
      researchProviders: compare.researchProviders,
      isResearchProvidersLoading: compare.isResearchProvidersLoading,
      allowJudgeMode: canJudge,
      allowCriticReview: canCritic,
      allowResearchMode: canResearch,
      selectedFileIds: compare.selectedFileIds,
      onSelectedFileIdsChange: compare.setSelectedFileIds,
      onIngestFiles: compare.ingestFiles,
      isUploading: compare.isUploading,
      attachmentTray: compare.attachmentTray,
      attachmentChips: compare.attachmentChips,
      pluginMentions: compare.pluginMentions,
      t,
    },
    threadSettingsProps: {
      open: activePanel === ActiveThreadPanel.SETTINGS,
      onOpenChange: handleDialogOpenChange,
      t,
      systemPrompt: data.threadSettings.systemPrompt,
      onSystemPromptChange: data.threadSettings.setSystemPrompt,
      temperature: data.threadSettings.temperature,
      onTemperatureChange: data.threadSettings.setTemperature,
      maxTokens: data.threadSettings.maxTokens,
      onMaxTokensChange: data.threadSettings.setMaxTokens,
      selectedModel: data.threadSettings.selectedModel,
      onModelChange: data.threadSettings.handleModelChange,
      contextPackIds: data.threadSettings.contextPackIds,
      onContextPackIdsChange: data.threadSettings.setContextPackIds,
      useMemory: data.threadSettings.useMemory,
      onUseMemoryChange: data.threadSettings.setUseMemory,
      useContext: data.threadSettings.useContext,
      onUseContextChange: data.threadSettings.setUseContext,
      useCrossThreadContext: data.threadSettings.useCrossThreadContext,
      onUseCrossThreadContextChange: data.threadSettings.setUseCrossThreadContext,
      onSave: data.threadSettings.handleSave,
      isPending: data.threadSettings.isPending,
      maxTokensError: data.threadSettings.maxTokensError,
      canSave: data.threadSettings.canSave,
    },
    threadQualityPanelProps: {
      open: activePanel === ActiveThreadPanel.QUALITY,
      onOpenChange: handleDialogOpenChange,
      t,
      judgeEnabled: data.threadSettings.judgeEnabled,
      onJudgeEnabledChange: data.threadSettings.setJudgeEnabled,
      judgeModel: data.threadSettings.judgeModel,
      onJudgeModelChange: data.threadSettings.setJudgeModel,
      judgeModelOptions: localScope.judgeOptions(data.threadSettings.judgeModelOptions),
      judgeModelOptionsLoading: data.threadSettings.judgeModelOptionsLoading,
      criticEnabled: data.threadSettings.criticEnabled,
      onCriticEnabledChange: data.threadSettings.setCriticEnabled,
      criticModel: data.threadSettings.criticModel,
      onCriticModelChange: data.threadSettings.setCriticModel,
      criticEnablementDisabled: data.threadSettings.criticEnablementDisabled,
      qualityThreshold: data.threadSettings.qualityThreshold,
      onQualityThresholdChange: data.threadSettings.setQualityThreshold,
      maxReRouteAttempts: data.threadSettings.maxReRouteAttempts,
      onMaxReRouteAttemptsChange: data.threadSettings.setMaxReRouteAttempts,
      onSave: data.threadSettings.handleSave,
      isPending: data.threadSettings.isPending,
      canSave: data.threadSettings.canSave,
      allowJudgeMode: canJudge,
      allowCriticReview: canCritic,
    },
    virtualizedMessagesProps: data.virtualizedMessagesProps,
    // Its own prop rather than a reach into the list's bag: the search panel is
    // the only consumer, and the list itself never scrolls on its own behalf.
    onJumpToMessage: jumpToMessage,
    showInlineActions,
    // The rail beside the conversation, from `sm` up. Same five controls the
    // header row used to carry; `collapsePrimaryActions: false` on its menu
    // because the four above it are already rendered as buttons.
    actionRailProps: {
      canCompare,
      compareLabel: t('compare.title'),
      compareIsOpen: activePanel === ActiveThreadPanel.COMPARE,
      onCompare: () => togglePanel(ActiveThreadPanel.COMPARE),
      canUseQualityControls: canJudge || canCritic,
      qualityLabel: t('chat.judgeReferee'),
      qualityIsOpen: activePanel === ActiveThreadPanel.QUALITY,
      onQuality: () => togglePanel(ActiveThreadPanel.QUALITY),
      searchLabel: t('chat.search.action'),
      searchIsOpen: search.isOpen,
      onSearch: search.isOpen ? search.close : search.open,
      shareButtonProps: share.buttonProps,
      // The same bag the header uses. It is safe to share because the rail only
      // renders when showInlineActions is true, which is exactly when
      // `collapsePrimaryActions` is false — the four primary actions are the
      // buttons above it, so the menu must not repeat them.
      menuProps: headerMenuProps,
    },
    headerMenuProps,
    questionPanelProps: {
      openSet: openQuestionSet,
      isBusy: data.isSending || data.isWaitingForResponse,
      onSubmit: data.handleAnswerQuestions,
    },
    composerProps: {
      onSend: data.handleSend,
      isPending: data.isSending,
      isAnswering: data.isWaitingForResponse,
      selectedModel: data.threadSettings.selectedModel,
      onModelChange: data.threadSettings.handleModelChange,
      threadId,
      recallHistory,
    },
  };

  return { shellProps };
};
