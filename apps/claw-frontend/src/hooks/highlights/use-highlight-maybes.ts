import type { HighlightJobDetail, HighlightMaybeView } from '@claw/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_MAYBE_FINISHED_STATUSES } from '@/constants/highlight.constants';
import { useTranslation } from '@/lib/i18n';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightMaybesResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import {
  highlightMaybeConfirmText,
  highlightMaybePickBody,
  highlightMaybePriceText,
} from '@/utilities/highlight-maybe.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * The moments that scored below the quality bar and can still be made into a clip (owner decision
 * 8). Read only once the job is finished; after a pick the job runs again, so the list is read
 * again (and the other picks wait) until it finishes. A pick is idempotent on the server.
 */
export function useHighlightMaybes(
  job: HighlightJobDetail,
  allowNewWork: boolean,
): UseHighlightMaybesResult {
  const { t, locale } = useTranslation();
  const client = useQueryClient();
  const [hasPicked, setHasPicked] = useState(false);
  const [confirming, setConfirming] = useState<HighlightMaybeView | null>(null);
  const isFinished = HIGHLIGHT_MAYBE_FINISHED_STATUSES.has(job.status);
  const query = useQuery({
    queryKey: queryKeys.highlights.maybes(job.id, job.status),
    queryFn: () => highlightRepository.listMaybes(job.id),
    enabled: allowNewWork && (isFinished || hasPicked),
  });
  const mutation = useMutation({
    mutationFn: (item: HighlightMaybeView) =>
      highlightRepository.pickMaybe(job.id, item.id, highlightMaybePickBody(query.data)),
    onSuccess: () => {
      setHasPicked(true);
      setConfirming(null);
      showToast.success({ title: t('common.success'), description: t('highlights.maybe.started') });
    },
    onError: (error: Error) => {
      setConfirming(null);
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.maybe.error'),
      });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.highlights.maybesRoot(job.id) });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(job.id) });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.job(job.id) });
    },
  });

  return {
    t,
    locale,
    items: query.data?.items ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    refresh: () => void query.refetch(),
    canPick: query.data?.canPick === true && !mutation.isPending,
    // The job runs again after a pick; only one pick is made at a time.
    isBusy: mutation.isPending || !isFinished,
    priceText: highlightMaybePriceText(query.data, t, locale),
    confirmDescription: highlightMaybeConfirmText(query.data, t, locale),
    confirming,
    isPicking: mutation.isPending,
    askPick: setConfirming,
    dismiss: () => setConfirming(null),
    confirm: () => {
      if (confirming !== null) {
        mutation.mutate(confirming);
      }
    },
  };
}
