import type { DeepResearchMoneyView } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useDeepResearchPublicRule } from '@/hooks/billing/use-pricing-stage-notice';
import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchCancelReturn } from '@/types/deep-research-chat.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';
import { deepCancelConsequenceOf } from '@/utilities/deep-research-money.utility';
import {
  deepResearchCancelKey,
  deepResearchRuleShares,
} from '@/utilities/deep-research-price-rule.utility';

/** Cancel with a confirmation. A cancel before the first search costs nothing (the server decides). */
export function useDeepResearchCancel(
  jobId: string,
  money?: DeepResearchMoneyView | null,
  onCancelled?: () => void,
): UseDeepResearchCancelReturn {
  const { t, locale } = useTranslation();
  const queryClient = useQueryClient();
  const rule = useDeepResearchPublicRule();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: () => deepResearchRepository.cancel(jobId),
    onSuccess: () => {
      setOpen(false);
      onCancelled?.();
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(jobId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.jobs() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.eligibility() });
    },
    onError: (error: unknown) => {
      showToast.error({
        title: t('common.error'),
        description: resolveApiErrorMessage(error, t, t('deepResearchChat.cancel.failed')),
      });
    },
  });
  return {
    open,
    setOpen,
    // Once the price rule is in force the box says what a cancel costs; before it, the old words stay.
    body: [
      rule === null
        ? t('deepResearchChat.cancel.body')
        : t(deepResearchCancelKey(rule), deepResearchRuleShares(rule, locale)),
      deepCancelConsequenceOf(money, t, locale),
    ]
      .filter((sentence) => sentence !== '')
      .join(' '),
    cancel: () => mutation.mutate(),
    isCancelling: mutation.isPending,
  };
}
