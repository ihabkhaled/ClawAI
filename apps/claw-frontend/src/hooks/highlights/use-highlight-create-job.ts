import { HighlightErrorCode } from '@claw/shared-types';
import type { HighlightCreateJobRequest } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import { ROUTES } from '@/constants/routes.constants';
import { useIdempotencyKey } from '@/hooks/highlights/use-idempotency-key';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import { clearHighlightDraft } from '@/utilities/highlight-draft.utility';
import {
  highlightErrorCodeOf,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';

/** `POST /highlights/jobs`. A changed price reloads the quote and needs a second press. */
export function useHighlightCreateJob(
  userId: string,
  onPriceChanged: () => void,
  onJobCreated: (probeToken: string) => void,
  t: TranslateFunction,
): {
  create: (request: HighlightCreateJobRequest) => void;
  isStarting: boolean;
  error: string | null;
} {
  const client = useQueryClient();
  const router = useRouter();
  const keyFor = useIdempotencyKey();
  const mutation = useMutation({
    mutationFn: (request: HighlightCreateJobRequest) =>
      highlightRepository.createJob(request, keyFor(request)),
    onSuccess: (job, request) => {
      clearHighlightDraft(userId);
      onJobCreated(request.probeToken);
      // Not `highlights.all`: that asks the estimate again with the token this job just used up.
      void client.invalidateQueries({ queryKey: queryKeys.highlights.jobs() });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.config() });
      router.push(ROUTES.HIGHLIGHT_JOB(job.id));
    },
    onError: (error: Error) => {
      if (highlightErrorCodeOf(error) === HighlightErrorCode.HIGHLIGHT_POLICY_CHANGED) {
        void client.invalidateQueries({ queryKey: queryKeys.highlights.config() });
        onPriceChanged();
      }
    },
  });

  return {
    create: (request) => (mutation.isPending ? undefined : mutation.mutate(request)),
    isStarting: mutation.isPending,
    error: mutation.isError
      ? highlightRequestErrorMessage(mutation.error, t, 'highlights.errors.unknown')
      : null,
  };
}
