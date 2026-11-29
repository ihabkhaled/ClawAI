import { HighlightErrorCode } from '@claw/shared-types';
import type { HighlightClipView, HighlightUpdateClipRequest } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { HighlightClipCopy, UseHighlightClipEditResult } from '@/types/highlight.types';
import {
  buildHighlightClipUpdate,
  hasHighlightCopyErrors,
  validateHighlightClipCopy,
} from '@/utilities/highlight-clip.utility';
import {
  highlightErrorCodeOf,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Editing a clip's title, description and tags. A stale version reloads the clips. */
export function useHighlightClipEdit(
  clip: HighlightClipView,
  t: TranslateFunction,
): UseHighlightClipEditResult {
  const client = useQueryClient();
  const [draft, setDraft] = useState<HighlightClipCopy | null>(null);
  const copy = draft ?? { title: clip.title, description: clip.description, tags: clip.tags };
  const errors = validateHighlightClipCopy(copy);
  const reload = (): void =>
    void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(clip.jobId) });
  const mutation = useMutation({
    mutationFn: (input: HighlightUpdateClipRequest) =>
      highlightRepository.updateClip(clip.id, input),
    onSuccess: () => {
      showToast.success({ title: t('common.success'), description: t('highlights.clips.saved') });
      setDraft(null);
      reload();
    },
    onError: (error: Error) => {
      if (highlightErrorCodeOf(error) === HighlightErrorCode.HIGHLIGHT_CLIP_VERSION_CONFLICT) {
        setDraft(null);
        reload();
      }
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.clips.saveError'),
      });
    },
  });

  return {
    isEditing: draft !== null,
    copy,
    errors,
    isSaving: mutation.isPending,
    open: () => setDraft(copy),
    close: () => setDraft(null),
    change: (patch) => setDraft((current) => ({ ...(current ?? copy), ...patch })),
    save: () => {
      if (!hasHighlightCopyErrors(errors) && !mutation.isPending) {
        mutation.mutate(buildHighlightClipUpdate(clip, copy));
      }
    },
  };
}
