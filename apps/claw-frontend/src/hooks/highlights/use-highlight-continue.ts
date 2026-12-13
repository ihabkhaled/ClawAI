import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseHighlightContinueResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import {
  highlightRetryHref,
  isHighlightContinueRefused,
} from '@/utilities/highlight-retry.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * Retry of a FAILED job (ADR-270 amendment): the same job goes back to the queue and carries on
 * from where it stopped. When the server says it cannot (409 or 422: a refund already started, the
 * results are gone, ...), the user is sent to the wizard filled in from the job, as before.
 */
export function useHighlightContinue(
  jobId: string,
  t: TranslateFunction,
): UseHighlightContinueResult {
  const client = useQueryClient();
  const router = useRouter();
  const mutation = useMutation({
    mutationFn: () => highlightRepository.continueJob(jobId),
    onSuccess: (job) => {
      // The page shows it running again at once; the stream then takes over.
      client.setQueryData(queryKeys.highlights.job(jobId), job);
      void client.invalidateQueries({ queryKey: queryKeys.highlights.jobs() });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.previousJobsRoot() });
      showToast.success({
        title: t('common.success'),
        description: t('highlights.retry.continued'),
      });
    },
    onError: (error: Error) => {
      if (isHighlightContinueRefused(error)) {
        router.push(highlightRetryHref(jobId));
        return;
      }
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.retry.continueError'),
      });
    },
  });

  return { isContinuing: mutation.isPending, continueJob: () => mutation.mutate() };
}
