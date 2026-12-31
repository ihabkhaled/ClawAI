import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { DEEP_SHARE_TRANSLATION_LIMIT_STATUS } from '@/constants/deep-research-share.constants';
import { DeepReportTranslationStatus } from '@/enums/deep-research-report.enum';
import { DeepShareState } from '@/enums/deep-share-state.enum';
import type { Locale } from '@/enums/locale.enum';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';
import { deepResearchShareRepository } from '@/repositories/research/deep-research-share.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import { useAuthStore } from '@/stores/auth.store';
import type {
  DeepSharePublicView,
  UseSharedReportTranslationReturn,
} from '@/types/deep-research-share.types';
import { deepReportPollMs } from '@/utilities/deep-research-report.utility';

/** A shared report in the reader's chosen language. Nothing is asked unless a signed-in reader picks one. */
export function useSharedReportTranslation(
  token: string,
  view: DeepSharePublicView,
): UseSharedReportTranslationReturn {
  const client = useQueryClient();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [chosen, setChosen] = useState<{ locale: Locale; revision: number } | null>(null);
  // A new saved version goes back to the original: asking again would spend the reader's daily count unasked.
  const locale = chosen !== null && chosen.revision === view.revision ? chosen.locale : null;
  const original = view.reportMarkdown ?? '';
  const isOffered =
    view.translationEnabled === true && view.state === DeepShareState.FINISHED && original !== '';
  const translation = useQuery({
    queryKey: queryKeys.deepResearch.sharedTranslation(token, view.revision, locale ?? ''),
    queryFn: () => deepResearchShareRepository.translation(token, locale as Locale),
    enabled: locale !== null && isAuthenticated,
    gcTime: 0,
    refetchInterval: (query) => deepReportPollMs(query.state.data, query.state.dataUpdateCount),
  });
  const request = useMutation({
    mutationFn: (target: Locale) => deepResearchShareRepository.translate(token, target),
    onSuccess: async (answer) => {
      const queryKey = queryKeys.deepResearch.sharedTranslation(
        token,
        answer.revision,
        answer.locale,
      );
      // A status call sent before the request can answer after it; it must not overwrite this.
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, answer);
    },
  });
  const translated = locale === null ? null : (translation.data?.markdown ?? null);
  const isLimit =
    request.error instanceof ApiClientError &&
    request.error.status === DEEP_SHARE_TRANSLATION_LIMIT_STATUS;
  const isFailed =
    locale !== null &&
    (request.isError || translation.data?.status === DeepReportTranslationStatus.FAILED);
  const failureKey = isLimit
    ? 'deepResearchShare.translateLimit'
    : 'deepResearchJobs.report.translateFailed';
  return {
    content: translated ?? original,
    locale,
    isOffered,
    canChoose: isOffered && isAuthenticated,
    isTranslating:
      request.isPending || translation.data?.status === DeepReportTranslationStatus.PENDING,
    isTranslated: translated !== null,
    errorKey: isFailed ? failureKey : null,
    chooseLocale: (value) => {
      const next = SUPPORTED_LOCALES.find((entry) => entry.locale === value)?.locale ?? null;
      request.reset();
      setChosen(next === null ? null : { locale: next, revision: view.revision });
      if (next !== null) {
        request.mutate(next);
      }
    },
  };
}
