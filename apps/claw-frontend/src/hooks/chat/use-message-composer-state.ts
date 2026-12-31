import { useCallback, useEffect, useRef, useState } from 'react';

import { COMPOSER_SEED_STORAGE_KEY } from '@/constants/chat.constants';
import { DEFAULT_RESEARCH_OPTIONS } from '@/constants/research.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useComposerMaskEdit } from '@/hooks/chat/use-composer-mask-edit';
import { usePluginMentionSelection } from '@/hooks/chat/use-plugin-mention-selection';
import { useComposerAttachments } from '@/hooks/files/use-composer-attachments';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import { useResearchProviders } from '@/hooks/research/use-research-providers';
import { useTranslation } from '@/lib/i18n';
import { sendMessageSchema } from '@/lib/validation/message.schema';
import type {
  ResearchOptions,
  UseMessageComposerStateParams,
  UseMessageComposerStateReturn,
} from '@/types';
import type { DeepResearchSendChoice } from '@/types/deep-research-chat.types';
import type { DeepResearchDisclosureText } from '@/types/deep-research-disclosure.types';
import { logger } from '@/utilities';
import {
  clearComposerDraft,
  readComposerDraft,
  writeComposerDraft,
} from '@/utilities/composer-draft.utility';
import { deepFocusOf } from '@/utilities/deep-research-chat.utility';

export const useMessageComposerState = ({
  onSend,
  isPending,
  selectedModel,
  threadId,
  quoteCount = 0,
}: UseMessageComposerStateParams): UseMessageComposerStateReturn => {
  // Seeded from the saved draft rather than restored in an effect: an effect
  // would render an empty composer first and then fill it, which reads as the
  // page overwriting what you typed.
  const { t } = useTranslation();
  const [content, setContent] = useState(() => readComposerDraft(threadId));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [research, setResearch] = useState<ResearchOptions>(DEFAULT_RESEARCH_OPTIONS);
  const providerQuery = useResearchProviders();
  const deepResearchGuard = useDeepResearchSendGuard({ selectedModel });
  const pluginMentions = usePluginMentionSelection({ value: content, onValueChange: setContent });
  const {
    ingestFiles,
    removeAttachment,
    pendingUploads,
    isUploading: isUploadingAttachment,
    hasFailedUpload,
    progress: attachmentUploadProgress,
    uploads: attachmentUploads,
    dismissUpload: dismissAttachmentUpload,
  } = useComposerAttachments({
    selectedFileIds,
    onChange: setSelectedFileIds,
    disabled: isPending,
  });

  const maskEdit = useComposerMaskEdit({
    selectedFileIds,
    onSelectedFileIdsChange: setSelectedFileIds,
  });
  const { consumeMaskFor } = maskEdit;

  // Put the text back when a send was refused.
  //
  // The composer clears optimistically, so a refusal — a spent quota above all
  // — used to destroy what the user had just typed. The send's error handler
  // rewrites the draft; this restores it once the request settles, but ONLY
  // into an empty composer, so it can never overwrite something typed since.
  const wasPendingRef = useRef(false);
  useEffect(() => {
    const settled = wasPendingRef.current && !isPending;
    wasPendingRef.current = isPending;
    if (!settled) {
      return;
    }
    const draft = readComposerDraft(threadId);
    if (draft.trim().length > 0) {
      setContent((prev) => (prev.length > 0 ? prev : draft));
    }
  }, [isPending, threadId]);

  // Hydrate the composer from a one-shot seed written by the /chat
  // suggested-prompt buttons. Read on mount, then immediately clear the key
  // so navigating away and back doesn't re-seed. Skip if the user already
  // typed (content !== '') — happens when the effect races with hot reload.
  useEffect(() => {
    try {
      const seed = window.localStorage.getItem(COMPOSER_SEED_STORAGE_KEY);
      if (seed !== null && seed.trim().length > 0) {
        window.localStorage.removeItem(COMPOSER_SEED_STORAGE_KEY);
        setContent((prev) => (prev.length > 0 ? prev : seed));
        logger.info({
          component: 'chat',
          action: 'composer-seed-consumed',
          message: 'Pre-filled composer from suggested-prompt seed',
          details: { length: seed.length },
        });
      }
    } catch (error) {
      logger.warn({
        component: 'chat',
        action: 'composer-seed-read',
        message: 'localStorage read failed; suggested prompt seed not applied',
        details: { error: (error as Error).message },
      });
    }
  }, []);

  // Persist on every keystroke. localStorage writes are synchronous but cheap
  // at this size, and debouncing would lose the last few characters on the exact
  // event this exists for — a crash or a tab close mid-sentence.
  useEffect(() => {
    writeComposerDraft(threadId, content);
  }, [content, threadId]);

  const validateAndSend = useCallback((): boolean => {
    // A file's progress reaches 100% the instant the last BYTE lands; the
    // real completion — server-side chunk reassembly, the antivirus/magic-byte
    // scan, and the id landing in selectedFileIds — happens after that. The
    // Enter key calls `submit()` directly and bypasses whatever the send
    // button's `disabled` prop says, so this has to be the one choke point
    // both paths go through: a message sent while `isUploadingAttachment` is
    // still true went out with no attachment at all, and the model answered
    // as if nothing had been sent (2026-09-24).
    if (isUploadingAttachment) {
      setValidationError(t('chat.attachment.stillUploadingRefusal'));
      return false;
    }
    // The same choke point for a file that never made it: the message would go without it.
    if (hasFailedUpload) {
      setValidationError(t('chat.attachment.failedRefusal'));
      return false;
    }
    // Files alone are a message: an empty prompt with a voice note or a PDF
    // attached is sent as-is, and chat-service tells the model to respond to
    // the attachment itself. A quoted selection counts the same way — "explain
    // this" with nothing typed is a complete question.
    const result = sendMessageSchema.safeParse({
      content: content.trim(),
      fileCount: selectedFileIds.length + quoteCount,
    });
    if (!result.success) {
      logger.warn({
        component: 'chat',
        action: 'validation-error',
        message: 'Message validation failed',
        details: { error: result.error.issues[0]?.message },
      });
      setValidationError(result.error.issues[0]?.message ?? 'Invalid message');
      return false;
    }
    setValidationError(null);
    logger.debug({
      component: 'chat',
      action: 'compose-submit',
      message: 'Submitting composed message',
      details: {
        contentLength: result.data.content.length,
        hasModelOverride: selectedModel !== null,
        fileCount: selectedFileIds.length,
        researchMode: research.mode,
      },
    });
    // One id per press of Send, kept for the consent retry, so a repeat can never start a second job.
    const clientRequestId = crypto.randomUUID();
    const dispatch = (
      confirmedPriceMicroUsd: number | null,
      choice?: DeepResearchSendChoice,
    ): void => {
      const sentFileIds = selectedFileIds.length > 0 ? selectedFileIds : undefined;
      // The box's "use this model" button replaces the picked model for this one send.
      const sentModel =
        choice?.model === undefined
          ? (selectedModel ?? undefined)
          : { ...choice.model, displayName: choice.model.model };
      const sentResearch =
        research.mode === ResearchMode.NONE
          ? undefined
          : {
              ...research,
              ...(research.mode === ResearchMode.DEEP ? { clientRequestId } : {}),
              ...(confirmedPriceMicroUsd !== null
                ? { confirmedPaid: true, confirmedPriceMicroUsd }
                : {}),
              ...(choice?.smallerReport === true ? { smallerReport: true } : {}),
              ...(choice?.disclosureConsent === undefined
                ? {}
                : { disclosureConsent: choice.disclosureConsent }),
              ...(choice?.budgetMicroUsd === undefined
                ? {}
                : { budgetMicroUsd: choice.budgetMicroUsd }),
              ...(choice?.deepResearchOptions === undefined
                ? {}
                : { deepResearchOptions: choice.deepResearchOptions }),
            };
      const maskFileId = consumeMaskFor(sentFileIds);
      const sentPluginRefs = pluginMentions.payload.pluginRefs;
      if (sentPluginRefs !== undefined) {
        onSend(
          result.data.content,
          sentModel,
          sentFileIds,
          sentResearch,
          maskFileId,
          sentPluginRefs,
        );
      } else if (maskFileId === undefined) {
        onSend(result.data.content, sentModel, sentFileIds, sentResearch);
      } else {
        onSend(result.data.content, sentModel, sentFileIds, sentResearch, maskFileId);
      }
      setContent('');
      // Cleared explicitly rather than left to the effect: the message has been
      // sent, so a draft of it is no longer a draft.
      clearComposerDraft(threadId);
      setSelectedFileIds([]);
      // A mention belongs to one message, like the files above.
      pluginMentions.clear();

      // One Deep research per pick: the next message is an ordinary one again.
      if (research.mode === ResearchMode.DEEP) {
        setResearch(DEFAULT_RESEARCH_OPTIONS);
      }
    };
    // Deep research asks first (warnings, the price): the send waits for the box and the composer
    // keeps the text until the user confirms.
    const subject = {
      topic: result.data.content,
      focus: deepFocusOf(research),
      onRedacted: (text: DeepResearchDisclosureText) => {
        setContent(text.topic);
        if (text.focus !== null) {
          setResearch((current) => ({ ...current, focus: text.focus ?? '' }));
        }
      },
    };
    if (deepResearchGuard.intercept(research, dispatch, subject)) {
      return false;
    }
    dispatch(null);
    return true;
  }, [
    content,
    onSend,
    selectedModel,
    selectedFileIds,
    research,
    threadId,
    isUploadingAttachment,
    hasFailedUpload,
    consumeMaskFor,
    quoteCount,
    pluginMentions,
    deepResearchGuard,
    t,
  ]);

  const handleSubmit = useCallback(
    (e: React.FormEvent): void => {
      e.preventDefault();
      if (isPending) {
        return;
      }
      validateAndSend();
    },
    [isPending, validateAndSend],
  );

  // Event-free submit for RichPromptTextarea, which owns the Enter contract
  // itself (plain Enter submits, Shift+Enter inserts a newline, and neither
  // fires mid-IME-composition). The textarea previously received a raw
  // onKeyDown from here, which submitted on Enter while a Japanese or Chinese
  // candidate list was open and sent a half-composed word.
  const submit = useCallback((): void => {
    if (isPending) {
      return;
    }
    validateAndSend();
  }, [isPending, validateAndSend]);

  // Value-in / value-out rather than the change event: the shared textarea
  // hands back a string so both its callers stay free of DOM event plumbing.
  const handleValueChange = useCallback(
    (value: string): void => {
      setContent(value);
      if (validationError) {
        setValidationError(null);
      }
    },
    [validationError],
  );

  return {
    content,
    setContent,
    // The failed-file refusal goes away with the file it was about.
    validationError:
      !hasFailedUpload && validationError === t('chat.attachment.failedRefusal')
        ? null
        : validationError,
    selectedFileIds,
    setSelectedFileIds,
    research,
    setResearch,
    researchProviders: providerQuery.providers,
    isResearchProvidersLoading: providerQuery.isLoading,
    handleSubmit,
    submit,
    handleValueChange,
    ingestFiles,
    isUploadingAttachment,
    attachmentUploadProgress,
    attachmentUploads,
    dismissAttachmentUpload,
    pendingUploads,
    removeAttachment,
    maskEdit,
    pluginMentions,
    deepResearchGuard,
  };
};
