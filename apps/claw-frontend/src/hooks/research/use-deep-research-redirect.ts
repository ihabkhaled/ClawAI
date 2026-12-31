import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { DEEP_RESEARCH_PRIVACY_CODES } from '@/constants/deep-research.constants';
import { useDeepResearchDisclosure } from '@/hooks/research/use-deep-research-disclosure';
import { useTranslation } from '@/lib/i18n';
import { deepResearchOwnerPauseRepository } from '@/repositories/research/deep-research-owner-pause.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import type {
  DeepResearchRedirectProps,
  DeepResearchRedirectRequest,
  UseDeepResearchRedirectReturn,
} from '@/types/deep-research-owner-pause.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';

/** A new focus for the rest of a paused job. The server decides, and asks for consent when the words need it. */
export function useDeepResearchRedirect({
  job,
  pauseRef,
}: Omit<DeepResearchRedirectProps, 'remaining'>): UseDeepResearchRedirectReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(job.focus ?? '');
  const failed = (error: unknown): void => {
    showToast.error({
      title: t('common.error'),
      description: resolveApiErrorMessage(error, t, t('deepResearchJobs.ownerPause.failed')),
    });
  };
  const redirect = useMutation({
    mutationFn: (request: DeepResearchRedirectRequest) =>
      deepResearchOwnerPauseRepository.resume(job.id, pauseRef, request),
    onSuccess: () => setOpen(false),
    onError: (error, request) => {
      if (
        request.disclosureConsent === undefined &&
        error instanceof ApiClientError &&
        DEEP_RESEARCH_PRIVACY_CODES.has(error.code ?? '')
      ) {
        privacy.gate({
          topic: job.topic ?? '',
          questions: job.questions ?? [],
          focus: request.focus,
        });
        return;
      }
      failed(error);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(job.id) }),
  });
  const privacy = useDeepResearchDisclosure({
    enabled: true,
    onCleared: ({ focus: cleared, disclosureConsent }) => {
      if (cleared !== undefined && disclosureConsent !== undefined) {
        redirect.mutate({ focus: cleared, disclosureConsent });
      }
    },
    onRedacted: (text) => setFocus(text.focus ?? ''),
    onFailed: failed,
  });
  const words = focus.trim();
  return {
    open,
    setOpen,
    focus,
    setFocus,
    // The same focus is a plain resume, which has its own button.
    canSend: words.length > 0 && words !== (job.focus ?? '').trim(),
    send: () => redirect.mutate({ focus: words }),
    isSending: redirect.isPending || privacy.isChecking,
    disclosure: privacy.disclosure,
  };
}
