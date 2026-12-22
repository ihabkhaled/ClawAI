import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

import { ROUTES } from '@/constants';
import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchAcceptedAnswer,
  UseDeepResearchHandoverReturn,
} from '@/types/deep-research-surface.types';
import { readDeepResearchApiCode } from '@/utilities/deep-research-chat.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * What a surface does with the answer of its send route when Deep research may be involved.
 *
 * Accepted as a Deep research start: open the thread, where the progress card is and the answers appear; the
 * surface itself starts no polling and draws no "waiting for answers". A refusal with a Deep research code reads
 * as the same words as in chat and refreshes the dropdown's allowance; any other failure reads as before.
 */
export function useDeepResearchHandover(): UseDeepResearchHandoverReturn {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const handOver = useCallback(
    (answer: DeepResearchAcceptedAnswer): boolean => {
      if (answer.deepResearch !== true && answer.fileAnswer !== true) {
        return false;
      }
      router.push(ROUTES.CHAT_THREAD(answer.threadId));
      return true;
    },
    [router],
  );

  const reportRefusal = useCallback(
    (error: unknown): void => {
      if (readDeepResearchApiCode(error) === null) {
        return;
      }
      // The count, credit or plan changed: the dropdown reads it again.
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.eligibility() });
      showToast.apiError(error, t('common.error'), { translate: t });
    },
    [queryClient, t],
  );

  const reportSendError = useCallback(
    (error: unknown, fallback: string): void => {
      if (readDeepResearchApiCode(error) === null) {
        showToast.apiError(error, fallback);
        return;
      }
      reportRefusal(error);
    },
    [reportRefusal],
  );

  return { handOver, reportSendError, reportRefusal };
}
