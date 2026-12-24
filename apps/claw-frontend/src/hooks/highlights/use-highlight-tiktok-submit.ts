import { HighlightErrorCode } from '@claw/shared-types';
import type { HighlightCreateTiktokPostsRequest } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useIdempotencyKey } from '@/hooks/highlights/use-idempotency-key';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type {
  HighlightTiktokDialogInput,
  UseHighlightTiktokSubmitResult,
} from '@/types/highlight-tiktok.types';
import {
  highlightErrorCodeOf,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Attest the rights when the job has none yet, then queue the posts. */
export function useHighlightTiktokSubmit(
  input: HighlightTiktokDialogInput,
  t: TranslateFunction,
): UseHighlightTiktokSubmitResult {
  const { job, rightsVersion, onClose } = input;
  const client = useQueryClient();
  const keyFor = useIdempotencyKey();
  const mutation = useMutation({
    mutationFn: async (request: HighlightCreateTiktokPostsRequest) => {
      if (!job.rightsAttested) {
        await highlightRepository.attestRights(job.id, { accepted: true, rightsVersion });
      }
      const key = keyFor({ jobId: job.id, request });
      await highlightTiktokRepository.createPosts(job.id, request, key);
    },
    onSuccess: () => {
      showToast.success({
        title: t('common.success'),
        description: t('highlights.tiktok.queued'),
      });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.tiktokPostsRoot() });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.job(job.id) });
      onClose();
    },
    // A refusal may mean the account or the waiting posts changed: read them again.
    onError: () => {
      void client.invalidateQueries({ queryKey: queryKeys.highlights.tiktokAccounts() });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.tiktokPostsRoot() });
    },
  });
  const errorText = (error: Error): string =>
    highlightErrorCodeOf(error) === HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED
      ? t('highlights.tiktok.sourceNotOwned')
      : highlightRequestErrorMessage(error, t, 'highlights.tiktok.submitError');

  return {
    send: (request) => (mutation.isPending ? undefined : mutation.mutate(request)),
    isSubmitting: mutation.isPending,
    error: mutation.isError ? errorText(mutation.error) : null,
  };
}
