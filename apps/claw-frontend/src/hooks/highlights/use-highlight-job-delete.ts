import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseHighlightJobDeleteResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Confirm, then delete one job. Uploaded YouTube videos stay; the dialog says so. */
export function useHighlightJobDelete(
  t: TranslateFunction,
  onDeleted?: () => void,
): UseHighlightJobDeleteResult {
  const client = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (jobId: string) => highlightRepository.deleteJob(jobId),
    onSuccess: () => {
      showToast.success({ title: t('common.success'), description: t('highlights.list.deleted') });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.jobs() });
      onDeleted?.();
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.list.deleteError'),
      }),
    onSettled: () => setPendingId(null),
  });

  return {
    pendingId,
    isDeleting: mutation.isPending,
    ask: setPendingId,
    dismiss: () => setPendingId(null),
    confirm: () => (pendingId === null ? undefined : mutation.mutate(pendingId)),
  };
}
