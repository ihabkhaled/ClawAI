import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { adminCreditRepository } from '@/repositories/admin/credit.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import type { UseAdminCreditWalletReturn } from '@/types/credit-hook.types';
import type { AdjustCreditRequest } from '@/types/credit.types';
import { resolveBillingErrorMessage } from '@/utilities/billing-error.utility';
import { showToast } from '@/utilities/toast.utility';

// An operator's lookup of, and adjustment to, one user's wallet.
//
// `lookedUpUserId` is the id actually fetched, never the id being typed: the
// query must not re-fire on every keystroke, and a stale snapshot for the
// PREVIOUS id must not be read as if it were the one just typed.
export function useAdminCreditWallet(): UseAdminCreditWalletReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [lookedUpUserId, setLookedUpUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.adminCredit.wallet(lookedUpUserId ?? ''),
    queryFn: () => adminCreditRepository.getWallet(lookedUpUserId ?? ''),
    enabled: lookedUpUserId !== null,
  });

  const lookup = useCallback((userId: string): void => {
    setError(null);
    setLookedUpUserId(userId);
  }, []);

  const adjustMutation = useMutation({
    mutationFn: (input: { userId: string; payload: AdjustCreditRequest }) =>
      adminCreditRepository.adjust(input.userId, input.payload),
    onSuccess: async (wallet, variables) => {
      setError(null);
      showToast.success({ title: t('adminCredit.adjustSucceeded') });
      queryClient.setQueryData(queryKeys.adminCredit.wallet(variables.userId), wallet);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.adminCredit.wallet(variables.userId),
      });
    },
    onError: (mutationError) => {
      const isUnknownUser =
        mutationError instanceof ApiClientError && mutationError.code === 'ENTITY_NOT_FOUND';
      const message = isUnknownUser
        ? t('adminCredit.userNotFound')
        : resolveBillingErrorMessage(mutationError, t, t('adminCredit.adjustFailed'));
      setError(message);
      showToast.error({ title: t('billing.error.title'), description: message });
    },
  });

  const adjust = useCallback(
    (userId: string, payload: AdjustCreditRequest, onAdjusted: () => void): void => {
      adjustMutation.mutate({ userId, payload }, { onSuccess: onAdjusted });
    },
    [adjustMutation],
  );

  return {
    wallet: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    lookedUpUserId,
    lookup,
    adjust,
    isAdjustPending: adjustMutation.isPending,
    error,
    clearError: useCallback(() => {
      setError(null);
    }, []),
  };
}
