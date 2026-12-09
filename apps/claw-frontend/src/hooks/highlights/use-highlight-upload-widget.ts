'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import {
  HIGHLIGHT_UPLOAD_KEPT_PHASES,
  HIGHLIGHT_UPLOAD_PAUSABLE_PHASES,
  HIGHLIGHT_UPLOAD_STOPPABLE_PHASES,
} from '@/constants/highlight-upload-state.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightUploadPhase, HighlightUploadProblemKind } from '@/enums/highlight.enum';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { highlightUploadManager } from '@/services/highlights/highlight-upload-manager';
import { useAuthStore } from '@/stores/auth.store';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type { TranslateFunction } from '@/types';
import type { HighlightUploadWidgetModel } from '@/types/highlight-upload.types';
import {
  formatHighlightKeptUntil,
  highlightUploadProblemMessage,
  highlightUploadStatusText,
} from '@/utilities/highlight-upload-message.utility';

/** The floating upload widget: shown on every portal page while an upload exists. */
export function useHighlightUploadWidget(t: TranslateFunction): HighlightUploadWidgetModel {
  const userId = useAuthStore((auth) => auth.user?.id ?? null);
  const state = useHighlightUploadStore();
  const pathname = useAppPathname();
  const router = useRouter();
  const [isConfirming, setConfirming] = useState(false);

  useEffect(() => {
    if (userId !== null) {
      void highlightUploadManager.restore(userId);
    }
  }, [userId]);

  const { phase } = state;
  const isReady = phase === HighlightUploadPhase.READY;
  const isFailed = phase === HighlightUploadPhase.FAILED;
  return {
    isVisible:
      phase !== HighlightUploadPhase.IDLE &&
      state.ownerUserId === userId &&
      (pathname !== ROUTES.HIGHLIGHT_NEW || state.isPanelElsewhere),
    state,
    message: highlightUploadProblemMessage(state.problem, t, state.maxSourceSeconds),
    statusText: highlightUploadStatusText(state, t),
    keptText:
      state.expiresAt !== null && HIGHLIGHT_UPLOAD_KEPT_PHASES.has(phase)
        ? t('highlights.upload.keptUntil', { time: formatHighlightKeptUntil(state.expiresAt) })
        : null,
    isConfirming,
    confirmTitle: t(isReady ? 'highlights.upload.disposeTitle' : 'highlights.upload.stopTitle'),
    confirmBody: t(isReady ? 'highlights.upload.disposeBody' : 'highlights.upload.stopBody'),
    confirmLabel: t(isReady ? 'highlights.upload.dispose' : 'highlights.upload.stop'),
    canPause: HIGHLIGHT_UPLOAD_PAUSABLE_PHASES.has(phase),
    canResume: phase === HighlightUploadPhase.PAUSED || (isFailed && state.canRetry),
    canContinue: phase === HighlightUploadPhase.NEEDS_FILE,
    canStartAgain: isFailed && state.problem?.kind === HighlightUploadProblemKind.SERVER_GONE,
    canStop: HIGHLIGHT_UPLOAD_STOPPABLE_PHASES.has(phase),
    canDispose: isReady || isFailed,
    pause: () => highlightUploadManager.pause(),
    resume: () => highlightUploadManager.resume(),
    askContinue: () => highlightUploadManager.setResumePrompt(true),
    startAgain: () => {
      highlightUploadManager.dispose();
      router.push(ROUTES.HIGHLIGHT_NEW);
    },
    askStop: () => setConfirming(true),
    // A checked file is real work to lose, so it is confirmed; a failed one has nothing to keep.
    dispose: () => (isReady ? setConfirming(true) : highlightUploadManager.dispose()),
    setConfirming,
    confirm: () => {
      setConfirming(false);
      highlightUploadManager.dispose();
    },
  };
}
