import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { MIN_NOTE_LENGTH, MIN_REFERENCE_LENGTH } from '@/constants/refund-resolution.constants';
import { RefundResolutionOutcome } from '@/enums/refund-resolution-outcome.enum';
import { useTranslation } from '@/lib/i18n';
import { refundsRepository } from '@/repositories/admin/refunds.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  RefundResolutionRequest,
  UseRefundResolutionResult,
} from '@/types/refund-resolution.types';
import { showToast } from '@/utilities';
import { resolveBillingErrorMessage } from '@/utilities/billing-error.utility';

export function useRefundResolution(refundId: string): UseRefundResolutionResult {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<RefundResolutionOutcome | null>(null);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const state = useQuery({
    queryKey: queryKeys.adminRefunds.gatewayState(refundId),
    queryFn: () => refundsRepository.getGatewayState(refundId),
    enabled: isOpen,
    staleTime: 0,
  });
  const mutation = useMutation({
    mutationFn: (input: RefundResolutionRequest) => refundsRepository.resolve(refundId, input),
    onSuccess: () => {
      showToast.success({ description: t('adminRefunds.resolveSuccess') });
      setOpen(false);
    },
    onError: (error: Error) => {
      const refusal = resolveBillingErrorMessage(error, t, '');
      if (refusal) {
        showToast.error({ description: refusal });
        return;
      }
      showToast.apiError(error, t('adminRefunds.failed'));
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.adminRefunds.all }),
  });

  function setIsOpen(next: boolean): void {
    if (next) {
      setOutcome(null);
      setReference('');
      setNote('');
      setIsInvalid(false);
    }
    setOpen(next);
  }

  function submit(): void {
    const isRefunded = outcome === RefundResolutionOutcome.REFUNDED;
    const isMissingReference = isRefunded && reference.trim().length < MIN_REFERENCE_LENGTH;
    if (outcome === null || isMissingReference || note.trim().length < MIN_NOTE_LENGTH) {
      setIsInvalid(true);
      return;
    }
    setIsInvalid(false);
    mutation.mutate({
      outcome,
      ...(isRefunded ? { providerReference: reference.trim() } : {}),
      note: note.trim(),
    });
  }

  return {
    isOpen,
    setIsOpen,
    gatewayState: state.data?.state ?? null,
    outcome,
    setOutcome,
    reference,
    setReference,
    note,
    setNote,
    isInvalid,
    isPending: mutation.isPending,
    submit,
  };
}
