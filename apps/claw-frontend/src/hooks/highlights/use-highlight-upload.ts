'use client';

import type { HighlightUploadView } from '@claw/shared-types';
import { useCallback, useState } from 'react';

import { HIGHLIGHT_UPLOAD_KEPT_PHASES } from '@/constants/highlight-upload-state.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import { useKeptHighlightUpload } from '@/hooks/highlights/use-kept-highlight-upload';
import { highlightUploadManager } from '@/services/highlights/highlight-upload-manager';
import { useAuthStore } from '@/stores/auth.store';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type {
  HighlightFileHandle,
  UseHighlightUploadInput,
  UseHighlightUploadResult,
} from '@/types/highlight-upload.types';
import { highlightUploadProblemMessage } from '@/utilities/highlight-upload-message.utility';

/**
 * The new-highlight page's view of the upload (ADR-254). The sending itself lives in the upload
 * manager, so leaving this page changes nothing. A kept upload of a failed job is only held here, for
 * this visit, and is never cancelled.
 */
export function useHighlightUpload(input: UseHighlightUploadInput): UseHighlightUploadResult {
  const { configuredMaxBytes, configuredMaxSeconds, t } = input;
  const { configuredMaxHeight = null, configuredMaxPixels = null } = input;
  const userId = useAuthStore((auth) => auth.user?.id ?? '');
  const state = useHighlightUploadStore();
  const [keptView, setKeptView] = useState<HighlightUploadView | null>(null);
  const kept = useKeptHighlightUpload(keptView);
  // Another account's upload is never shown, not even for the moment before it is cleared.
  const engine = state.ownerUserId === null || state.ownerUserId === userId ? state : null;
  const isKept = keptView !== null;
  const own = isKept ? null : engine;
  const phase = engine?.phase ?? HighlightUploadPhase.IDLE;
  const maxSeconds = state.maxSourceSeconds ?? configuredMaxSeconds;

  const choose = useCallback(
    (file: File, handle: HighlightFileHandle | null = null): void => {
      setKeptView(null);
      const limits = {
        maxSeconds: configuredMaxSeconds,
        maxBytes: configuredMaxBytes,
        maxHeight: configuredMaxHeight,
        maxPixels: configuredMaxPixels,
      };
      void highlightUploadManager.choose(file, { userId, limits }, handle);
    },
    [userId, configuredMaxBytes, configuredMaxSeconds, configuredMaxHeight, configuredMaxPixels],
  );

  const reset = useCallback((): void => {
    if (keptView === null) {
      highlightUploadManager.dispose();
      return;
    }
    setKeptView(null);
  }, [keptView]);

  const markUsed = useCallback(
    (probeToken: string): void => {
      if (kept.probe?.probeToken === probeToken) {
        setKeptView(null);
        return;
      }
      highlightUploadManager.markUsed(probeToken);
    },
    [kept.probe],
  );

  return {
    phase: isKept ? kept.phase : phase,
    probe: isKept ? kept.probe : (own?.probe ?? null),
    fileName: own?.fileName ?? null,
    fileBytes: own?.fileBytes ?? null,
    progress: own?.progress ?? null,
    error: isKept
      ? kept.error(t)
      : highlightUploadProblemMessage(own?.problem ?? null, t, maxSeconds),
    canRetry: own?.canRetry === true,
    lengthUnchecked: own?.lengthUnchecked === true,
    keptUntil: own !== null && HIGHLIGHT_UPLOAD_KEPT_PHASES.has(phase) ? own.expiresAt : null,
    hasHandle: own?.hasHandle === true,
    maxSourceSeconds: maxSeconds,
    maxUploadBytes: state.maxUploadBytes ?? configuredMaxBytes,
    choose,
    adopt: setKeptView,
    retry: useCallback(() => highlightUploadManager.resume(), []),
    pause: useCallback(() => highlightUploadManager.pause(), []),
    resume: useCallback(() => highlightUploadManager.resume(), []),
    continueUpload: useCallback(() => void highlightUploadManager.continueWithHandle(), []),
    reset,
    markUsed,
  };
}
