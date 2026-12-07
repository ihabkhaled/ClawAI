'use client';

import { HighlightUploadStatus, type HighlightUploadView } from '@claw/shared-types';
import { useEffect, useState } from 'react';

import {
  HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS,
  HIGHLIGHT_UPLOAD_REFRESH_MIN_MS,
} from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type { UseKeptHighlightUploadResult } from '@/types/highlight-upload.types';

/**
 * The checked file a failed job kept, taken over for its Retry. It renews its source token like any
 * checked file; nothing here ever cancels it. While it is shown, the floating widget may stay on this
 * page for another upload that is still running.
 */
export function useKeptHighlightUpload(
  view: HighlightUploadView | null,
): UseKeptHighlightUploadResult {
  const [renewed, setRenewed] = useState<HighlightUploadView | null>(null);
  const [lostId, setLostId] = useState<string | null>(null);
  const current = renewed !== null && renewed.id === view?.id ? renewed : view;
  const isLost = view !== null && lostId === view.id;
  const probe = isLost ? null : (current?.source ?? null);
  const id = view?.id ?? null;
  const expiresAt = probe?.expiresAt ?? null;
  const patch = useHighlightUploadStore((state) => state.patch);

  useEffect(() => {
    patch({ isPanelElsewhere: id !== null });
    return () => patch({ isPanelElsewhere: false });
  }, [id, patch]);

  useEffect(() => {
    if (id === null || expiresAt === null) {
      return undefined;
    }
    const wait = Math.max(
      HIGHLIGHT_UPLOAD_REFRESH_MIN_MS,
      Date.parse(expiresAt) - Date.now() - HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS,
    );
    const timer = window.setTimeout(() => {
      highlightRepository
        .getUpload(id)
        .then((answer) => {
          if (answer.status === HighlightUploadStatus.READY && answer.source !== null) {
            setRenewed(answer);
            return;
          }
          setLostId(id);
        })
        .catch(() => setLostId(id));
    }, wait);
    return () => window.clearTimeout(timer);
  }, [id, expiresAt]);

  return {
    phase: isLost ? HighlightUploadPhase.FAILED : HighlightUploadPhase.READY,
    probe,
    error: (t) => (isLost ? t('highlights.upload.errors.expired') : null),
  };
}
