import type { HighlightCreatePublicationRequest } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useIdempotencyKey } from '@/hooks/highlights/use-idempotency-key';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { HighlightPublishDialogInput, HighlightPublishSubmit } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Attest the rights when the job has none yet, then queue one upload or one per ready clip. */
export function useHighlightPublishSubmit(
  input: HighlightPublishDialogInput,
  t: TranslateFunction,
): HighlightPublishSubmit {
  const { job, target, rightsVersion, onClose } = input;
  const client = useQueryClient();
  const keyFor = useIdempotencyKey();
  const mutation = useMutation({
    mutationFn: async (request: HighlightCreatePublicationRequest) => {
      if (!job.rightsAttested) {
        await highlightRepository.attestRights(job.id, { accepted: true, rightsVersion });
      }
      const key = keyFor({ clipId: target.clipId, jobId: job.id, request });
      await (target.clipId === null
        ? highlightRepository.publishJob(job.id, request, key)
        : highlightRepository.publishClip(target.clipId, request, key));
    },
    onSuccess: () => {
      showToast.success({
        title: t('common.success'),
        description: t('highlights.publication.queued'),
      });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.job(job.id) });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(job.id) });
      onClose();
    },
  });

  return {
    send: (request) => (mutation.isPending ? undefined : mutation.mutate(request)),
    isSubmitting: mutation.isPending,
    error: mutation.isError
      ? highlightRequestErrorMessage(mutation.error, t, 'highlights.publication.error')
      : null,
  };
}
