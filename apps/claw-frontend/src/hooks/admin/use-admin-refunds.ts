import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { refundsRepository } from '@/repositories/admin/refunds.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { CreateAdminRefundRequest, UseAdminRefundsPageResult } from '@/types';
import { showToast } from '@/utilities';
import { resolveBillingErrorMessage } from '@/utilities/billing-error.utility';
import { isAnswerLost, toRefundAttemptKey } from '@/utilities/refund-attempt.utility';

export function useAdminRefunds(): UseAdminRefundsPageResult {
  const { t, locale } = useTranslation();
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<Error | null>(null);
  // One idempotency key per refund attempt: it survives a retry whose first answer was lost.
  const attemptKeys = useRef(new Map<string, string>());
  const query = useQuery({
    queryKey: queryKeys.adminRefunds.refundableTransactions(),
    queryFn: () => refundsRepository.listRefundableTransactions(),
    staleTime: 15_000,
  });
  const mutation = useMutation({
    mutationFn: (input: CreateAdminRefundRequest) => refundsRepository.create(input),
    onMutate: (input) => {
      setPendingId(input.paymentTransactionId);
      setMutationError(null);
    },
    onSuccess: (_refund, input) => {
      attemptKeys.current.delete(toRefundAttemptKey(input));
      showToast.success({ description: t('adminRefunds.success') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminRefunds.all });
    },
    onError: (error: Error, input) => {
      setMutationError(error);
      if (!isAnswerLost(error)) {
        attemptKeys.current.delete(toRefundAttemptKey(input));
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminRefunds.all });
      // A refusal with its own sentence (and highest amount) is shown as that sentence.
      const refusal = resolveBillingErrorMessage(error, t, '');
      if (refusal) {
        showToast.error({ description: refusal });
        return;
      }
      showToast.apiError(error, t('adminRefunds.failed'));
    },
    onSettled: () => setPendingId(null),
  });

  const requestRefund = useCallback(
    (input: CreateAdminRefundRequest): void => {
      const attempt = toRefundAttemptKey(input);
      const idempotencyKey = attemptKeys.current.get(attempt) ?? input.idempotencyKey;
      attemptKeys.current.set(attempt, idempotencyKey);
      mutation.mutate({ ...input, idempotencyKey });
    },
    [mutation],
  );
  const clearMutationError = useCallback((): void => setMutationError(null), []);
  const retry = useCallback((): void => {
    void query.refetch();
  }, [query]);

  return {
    transactions: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: (query.error as Error | null) ?? null,
    pendingId,
    mutationError,
    requestRefund,
    clearMutationError,
    retry,
    locale,
    t,
  };
}
