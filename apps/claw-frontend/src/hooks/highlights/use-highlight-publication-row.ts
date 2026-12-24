import { HighlightPublicationStatus } from '@claw/shared-types';
import type { HighlightPublicationView, HighlightVisibility } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useHighlightCountdown } from '@/hooks/highlights/use-highlight-countdown';
import { useTranslation } from '@/lib/i18n';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightPublicationRowResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { highlightScheduledTime } from '@/utilities/highlight-publication.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * One upload: cancel, retry (an unknown outcome is confirmed first), visibility before it starts and
 * the set publish time while it is still ahead.
 */
export function useHighlightPublicationRow(
  publication: HighlightPublicationView,
): UseHighlightPublicationRowResult {
  const { t, locale } = useTranslation();
  const client = useQueryClient();
  const [confirmingRetry, setConfirmingRetry] = useState(false);
  const scheduledTime = highlightScheduledTime(publication);
  const timeLeft = useHighlightCountdown(scheduledTime);
  const action = useMutation({
    mutationFn: (run: () => Promise<void>) => run(),
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.publication.actionError'),
      }),
    // Also after a refusal: a 409 (the upload moved on, a cancel at 100%) means the row is stale.
    onSettled: () => {
      setConfirmingRetry(false);
      void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(publication.jobId) });
    },
  });
  const retryNow = (acceptDuplicateRisk: boolean): void =>
    action.mutate(() =>
      highlightRepository.retryPublication(
        publication.id,
        acceptDuplicateRisk ? { acceptDuplicateRisk: true } : {},
      ),
    );

  return {
    t,
    locale,
    scheduledFor: timeLeft !== null && timeLeft > 0 ? scheduledTime : null,
    isBusy: action.isPending,
    cancel: () => action.mutate(() => highlightRepository.cancelPublication(publication.id)),
    confirmingRetry,
    retry: () => {
      if (publication.status === HighlightPublicationStatus.OUTCOME_UNKNOWN) {
        setConfirmingRetry(true);
      } else {
        retryNow(false);
      }
    },
    dismissRetry: () => setConfirmingRetry(false),
    confirmRetry: () => retryNow(true),
    changeVisibility: (visibility: HighlightVisibility) =>
      action.mutate(() => highlightRepository.setPublicationVisibility(publication.id, visibility)),
  };
}
