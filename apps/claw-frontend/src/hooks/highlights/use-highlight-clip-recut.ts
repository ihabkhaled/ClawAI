import type { HighlightClipEditRequest, HighlightClipView } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { HighlightRecutDraft, UseHighlightClipRecutResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { checkHighlightRecut, highlightRecutDraft } from '@/utilities/highlight-recut.utility';
import { showToast } from '@/utilities/toast.utility';

/** The form that asks for a new cut of one clip. Open while it holds a draft. */
export function useHighlightClipRecut(
  clip: HighlightClipView,
  t: TranslateFunction,
): UseHighlightClipRecutResult {
  const client = useQueryClient();
  const [draft, setDraft] = useState<HighlightRecutDraft | null>(null);
  const checked = draft === null ? null : checkHighlightRecut(clip, draft);
  // Success or refusal, the server's view of the clip is the truth.
  const reload = (): void =>
    void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(clip.jobId) });
  const mutation = useMutation({
    mutationFn: (input: HighlightClipEditRequest) => highlightRepository.recutClip(clip.id, input),
    onSuccess: () => {
      setDraft(null);
      reload();
    },
    onError: (error: Error) => {
      reload();
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.recut.error'),
      });
    },
  });

  return {
    draft,
    problem: checked?.problem ?? null,
    isSubmitting: mutation.isPending,
    open: () => setDraft(highlightRecutDraft(clip)),
    close: () => setDraft(null),
    change: (patch) => setDraft((current) => (current === null ? null : { ...current, ...patch })),
    submit: () => {
      const request = checked?.request;
      if (request && !mutation.isPending) {
        mutation.mutate(request);
      }
    },
  };
}
