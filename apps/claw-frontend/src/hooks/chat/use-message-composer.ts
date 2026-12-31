'use client';

import { useMemo } from 'react';

import {
  COMPOSER_MAX_ROWS,
  COMPOSER_MIN_ROWS,
  NEW_THREAD_DRAFT_KEY,
} from '@/constants/chat.constants';
import { MEDIA_QUERY_LG_UP } from '@/constants/media-query.constants';
import { ComposerControlVariant, PlanFeature } from '@/enums';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useComposerAttachmentSurface } from '@/hooks/chat/use-composer-attachment-surface';
import { useComposerQuotes } from '@/hooks/chat/use-composer-quotes';
import { useMessageComposerState } from '@/hooks/chat/use-message-composer-state';
import { useModelMediaCapabilities } from '@/hooks/chat/use-model-media-capabilities';
import { useRegisterComposerDropTarget } from '@/hooks/chat/use-register-composer-drop-target';
import { useRegisterComposerRegionEdit } from '@/hooks/chat/use-register-composer-region-edit';
import { useMediaQuery } from '@/hooks/ui/use-media-query';
import { useTranslation } from '@/lib/i18n';
import type { MessageComposerProps, UseMessageComposerReturn } from '@/types';
import { hasSendableInput } from '@/utilities/composer-send.utility';
import { appendToDraft } from '@/utilities/prompt-template.utility';

/**
 * The one controller hook behind MessageComposer.
 *
 * The component used to call three hooks of its own, decide its own labels and
 * branch its own layout twice — a mobile control row and a desktop control row
 * rendered side by side with `md:hidden` / `hidden md:flex`, which mounted the
 * model picker, the attachment picker and their queries twice on every chat
 * page. This hook resolves the variant once from a media query and hands the
 * component a single prop bag.
 */
export function useMessageComposer(props: MessageComposerProps): UseMessageComposerReturn {
  const { t } = useTranslation();
  const planFeatures = usePlanFeatures();
  const isWideViewport = useMediaQuery(MEDIA_QUERY_LG_UP);
  const mediaCapabilities = useModelMediaCapabilities();
  const composerQuotes = useComposerQuotes(props.threadId ?? NEW_THREAD_DRAFT_KEY);
  const state = useMessageComposerState({
    quoteCount: composerQuotes.quotes.length,
    onSend: props.onSend,
    isPending: props.isPending,
    selectedModel: props.selectedModel,
    // A composer with no thread yet (the new-chat surface) still gets a draft,
    // under a stable key, so a message typed before the thread exists survives
    // a refresh too.
    threadId: props.threadId ?? NEW_THREAD_DRAFT_KEY,
  });

  // The same tray + chip strip every composer surface renders (Compare, the
  // in-thread Compare dialog and the labs included).
  const attachmentSource = useMemo(
    () => ({
      pendingUploads: state.pendingUploads,
      progress: state.attachmentUploadProgress,
      removeAttachment: state.removeAttachment,
      uploads: state.attachmentUploads,
      dismissUpload: state.dismissAttachmentUpload,
    }),
    [
      state.attachmentUploadProgress,
      state.attachmentUploads,
      state.dismissAttachmentUpload,
      state.pendingUploads,
      state.removeAttachment,
    ],
  );
  const { attachmentTray, attachmentChips } = useComposerAttachmentSurface({
    selectedFileIds: state.selectedFileIds,
    onSelectedFileIdsChange: state.setSelectedFileIds,
    attachments: attachmentSource,
    disabled: props.isPending,
  });

  const trayMaskEdit = useMemo(
    () => ({
      maskedFileId: state.maskEdit.mask?.sourceFileId ?? null,
      onOpen: state.maskEdit.openEditor,
      onClear: state.maskEdit.clearMask,
    }),
    [state.maskEdit.clearMask, state.maskEdit.mask, state.maskEdit.openEditor],
  );

  // A whole-panel drop lands here: the thread panel reads this composer's
  // ingest function from the drop-target store.
  useRegisterComposerDropTarget(state.ingestFiles);
  // "Edit a region" on a generated image opens this composer's mask editor.
  useRegisterComposerRegionEdit(state.maskEdit.openEditor);

  // Words or files. Still refused while an upload is in flight — that guard
  // lives in validateAndSend, which both Enter and the button go through.
  const extraInputCount = state.selectedFileIds.length + composerQuotes.quotes.length;
  const hasSendable = hasSendableInput(state.content, extraInputCount);

  return {
    isPending: props.isPending,
    quoteChips: {
      quotes: composerQuotes.quotes,
      onRemove: composerQuotes.removeQuote,
      heading: t('chat.quote.composerHeading'),
      removeLabel: t('chat.quote.remove'),
    },
    allowEmptySubmit: extraInputCount > 0,
    replaceNotice:
      props.isAnswering === true && hasSendable ? t('chat.composerMenu.sendStopsAnswer') : null,
    placeholder: t('chat.composerPlaceholder'),
    sendLabel: t('chat.sendMessage'),
    uploadingLabel: state.isUploadingAttachment ? t('chat.attachment.uploading') : null,
    uploadProgress: state.attachmentUploadProgress,
    validationError: state.validationError,
    canSubmit: !props.isPending && hasSendable && !state.isUploadingAttachment,
    content: state.content,
    minRows: COMPOSER_MIN_ROWS,
    maxRows: COMPOSER_MAX_ROWS,
    recallHistory: props.recallHistory,
    onValueChange: state.handleValueChange,
    onSubmitValue: state.submit,
    onFormSubmit: state.handleSubmit,
    onIngestFiles: state.ingestFiles,
    attachmentChips,
    attachmentTray: { ...attachmentTray, maskEdit: trayMaskEdit },
    maskEditDialog: {
      fileId: state.maskEdit.editingFileId,
      onClose: state.maskEdit.closeEditor,
      onApplied: state.maskEdit.applyMask,
    },
    pluginMentions: state.pluginMentions,
    deepResearchGate: {
      gate: state.deepResearchGuard.gate,
      open: state.deepResearchGuard.isOpen,
      onConfirm: state.deepResearchGuard.confirm,
      onClose: state.deepResearchGuard.close,
      disclosure: state.deepResearchGuard.disclosure,
    },
    toolbarProps: {
      selectedModel: props.selectedModel,
      onModelChange: props.onModelChange,
      disabled: props.isPending,
      // Compact everywhere — the toolbar is meant to be the quiet part of the
      // composer. Only the model trigger keeps its label above `lg`, because a
      // user who cannot see which model is about to answer has to open a menu
      // to find out — and below `lg` there is no room for the label anyway.
      controlVariant: ComposerControlVariant.Compact,
      showModelLabel: isWideViewport,
      selectedFileIds: state.selectedFileIds,
      onSelectedFileIdsChange: state.setSelectedFileIds,
      ingestFiles: state.ingestFiles,
      isUploadingAttachment: state.isUploadingAttachment,
      // A recorded note is an ordinary attachment: same upload pipeline
      // (antivirus, magic bytes), same selected list, same delivery.
      onRecorded: (file: File) => state.ingestFiles([file]),
      canSendAudio: mediaCapabilities.canSendAudio,
      canSendVideo: mediaCapabilities.canSendVideo,
      canResearch: planFeatures.has(PlanFeature.ALLOW_RESEARCH_MODE),
      research: state.research,
      onResearchChange: state.setResearch,
      researchProviders: state.researchProviders,
      isResearchProvidersLoading: state.isResearchProvidersLoading,
      threadId: props.threadId ?? null,
      draft: state.content,
      showCredit: isWideViewport,
      onInsertPrompt: (text: string) => state.setContent(appendToDraft(state.content, text)),
    },
  };
}
