'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { DeepResearchApiCode } from '@/enums/deep-research-chat.enum';
import { useDeepResearchDisclosure } from '@/hooks/research/use-deep-research-disclosure';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseMessageEditReturn } from '@/types';
import type { MessageEditRequest } from '@/types/deep-research-disclosure.types';
import { showToast } from '@/utilities';
import { readContextSaveMode } from '@/utilities/context-save-mode.utility';
import { readDeepResearchApiCode } from '@/utilities/deep-research-chat.utility';

import { useEditInBranch } from './use-edit-in-branch';

/**
 * Rewrites one prompt and runs the thread again from that point.
 *
 * The dialog exists because the action is destructive in a way a button label
 * cannot carry: everything below the edited message is deleted server-side,
 * since those were answers to a question that no longer exists. A reader has to
 * be told that before it happens, not after.
 *
 * The draft is seeded on open rather than held permanently: reopening after a
 * cancel should show the message as it stands, not the abandoned attempt.
 */
export function useMessageEdit(
  messageId: string,
  content: string,
  threadId: string,
  onRerunStarted?: () => void,
): UseMessageEditReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const [draft, setDraft] = useState(content);
  const branch = useEditInBranch(threadId, messageId);

  const { mutate, isPending } = useMutation({
    mutationFn: ({ next, consent }: MessageEditRequest) =>
      consent === undefined
        ? chatRepository.editMessage(messageId, next, readContextSaveMode())
        : chatRepository.editMessage(messageId, next, readContextSaveMode(), consent),
    onSuccess: () => {
      setOpen(false);
      // Both lists: the thread's messages changed, and the thread row's
      // preview and timestamp changed with them.
      void queryClient.invalidateQueries({ queryKey: queryKeys.threads.all });
      // A successful edit starts a run, exactly as sending or regenerating
      // does, and the page has to be told so it subscribes and polls for the
      // answer. Without this the run is invisible: the reply lands in the
      // database and shows up only when something else happens to refetch.
      onRerunStarted?.();
      showToast.success({ description: t('chat.edit.succeeded') });
    },
    onError: (error: unknown, { next, consent }: MessageEditRequest) => {
      // A Deep research question with sensitive details: ask, then save the same words again.
      if (
        consent === undefined &&
        readDeepResearchApiCode(error) === DeepResearchApiCode.DISCLOSURE_CONSENT
      ) {
        privacy.gate({ topic: next });
        return;
      }
      showToast.apiError(error, t('chat.edit.failed'));
    },
  });

  const privacy = useDeepResearchDisclosure({
    enabled: true,
    onCleared: ({ topic, disclosureConsent }) => {
      if (disclosureConsent !== undefined) {
        mutate({ next: topic, consent: disclosureConsent });
      }
    },
    onRedacted: (text) => setDraft(text.topic),
    onFailed: (error: unknown) => {
      showToast.apiError(error, t('chat.edit.failed'));
    },
  });

  const open = useCallback((): void => {
    setDraft(content);
    setOpen(true);
  }, [content]);

  const save = useCallback((): void => {
    const trimmed = draft.trim();
    if (trimmed.length === 0 || trimmed === content.trim()) {
      setOpen(false);
      return;
    }
    mutate({ next: trimmed });
  }, [content, draft, mutate]);

  return {
    isOpen,
    open,
    close: () => setOpen(false),
    draft,
    setDraft,
    save,
    isPending,
    disclosure: privacy.disclosure,
    // An unchanged or empty draft is a no-op, and the server refuses it anyway.
    canSave: draft.trim().length > 0 && draft.trim() !== content.trim(),
    // An unchanged draft is still a useful branch: "ask this again, elsewhere".
    saveAsBranch: () => {
      if (draft.trim().length > 0) {
        branch.editInBranch(draft.trim());
      }
    },
    isBranching: branch.isPending,
  };
}
