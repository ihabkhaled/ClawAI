'use client';

import { useRef } from 'react';

import { highlightUploadManager } from '@/services/highlights/highlight-upload-manager';
import { useAuthStore } from '@/stores/auth.store';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type { TranslateFunction } from '@/types';
import type { UseHighlightResumePromptResult } from '@/types/highlight-upload.types';
import {
  canPickHighlightHandle,
  pickHighlightFile,
} from '@/utilities/highlight-file-picker.utility';
import { formatHighlightKeptUntil } from '@/utilities/highlight-upload-message.utility';

/** "Continue uploading <name>?" after a reload or a reopened browser. */
export function useHighlightResumePrompt(t: TranslateFunction): UseHighlightResumePromptResult {
  const userId = useAuthStore((auth) => auth.user?.id ?? null);
  const state = useHighlightUploadStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const done =
    state.percent === null ? '' : t('highlights.upload.promptDone', { percent: state.percent });

  return {
    isOpen: state.isResumePrompt && state.ownerUserId === userId,
    title: `${t('highlights.upload.promptTitle', { name: state.fileName ?? '' })} ${done}`.trim(),
    keptText:
      state.expiresAt === null
        ? null
        : t('highlights.upload.keptUntil', { time: formatHighlightKeptUntil(state.expiresAt) }),
    inputRef,
    // With a stored handle only a permission is asked; otherwise the file must be picked again.
    onContinue: () => {
      if (state.hasHandle) {
        void highlightUploadManager.continueWithHandle();
        return;
      }
      if (!canPickHighlightHandle()) {
        inputRef.current?.click();
        return;
      }
      void pickHighlightFile().then((picked) => {
        if (picked !== null) {
          highlightUploadManager.resumeWith(picked.file, picked.handle);
        }
      });
    },
    onLater: () => highlightUploadManager.setResumePrompt(false),
    onDiscard: () => highlightUploadManager.dispose(),
    onPicked: (files) => {
      const file = files?.[0];
      if (file !== undefined) {
        highlightUploadManager.resumeWith(file, null);
      }
    },
  };
}
