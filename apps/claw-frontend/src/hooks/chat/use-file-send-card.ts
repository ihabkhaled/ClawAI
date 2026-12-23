import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { FileSendState } from '@/enums/file-send-state.enum';
import { FileSendStep } from '@/enums/file-send-step.enum';
import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import { fileSendRepository } from '@/repositories/workspace/file-send.repository';
import type {
  FileSendPreview,
  FileSendRequest,
  UseFileSendCardReturn,
} from '@/types/file-studio.types';
import { fileSendErrorText } from '@/utilities/file-send.utility';

/**
 * Two clicks: the first asks the server where the file would go, the second sends it. Nothing runs when the message
 * is only read, so opening an old chat never sends or prepares anything: it reads what became of the send before.
 */
export function useFileSendCard(request: FileSendRequest): UseFileSendCardReturn {
  const { t, locale } = useTranslation();
  const [cancelled, setCancelled] = useState(false);
  const [preview, setPreview] = useState<FileSendPreview | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const requestId = request.requestId ?? '';
  const receiptKey = queryKeys.fileSends.receipt(requestId);
  const receipt = useQuery({
    queryKey: receiptKey,
    queryFn: () => fileSendRepository.receipt(requestId),
    enabled: requestId !== '',
    // The card works without it: the server refuses a second send by itself.
    retry: false,
  });

  const prepare = useMutation({
    mutationFn: () => fileSendRepository.prepare(request, locale),
    onMutate: () => setErrorText(null),
    onSuccess: setPreview,
    onError: (error) => setErrorText(fileSendErrorText(error, 'STORAGE_FAILED', t)),
  });
  const send = useMutation({
    mutationFn: fileSendRepository.confirm,
    onMutate: () => setErrorText(null),
    onError: (error) => {
      // The confirmation is used up either way: the next try starts with a new check.
      setPreview(null);
      setErrorText(fileSendErrorText(error, 'DELIVERY_UNCERTAIN', t));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: receiptKey }),
  });

  const cancel = (): void => {
    if (preview !== null) {
      // The confirmation also expires by itself, so a failed cancel sends nothing.
      fileSendRepository.cancel(preview.deliveryId).catch(() => undefined);
    }
    setCancelled(true);
  };
  const waiting = preview === null ? FileSendStep.ASK : FileSendStep.CONFIRM;
  const open = cancelled ? FileSendStep.CANCELLED : waiting;
  const known = receipt.data?.state ?? null;
  const sentBefore =
    known === FileSendState.SENT
      ? { destination: receipt.data?.destination ?? '', url: receipt.data?.url ?? null }
      : null;
  const outcome = send.data ?? sentBefore;
  const isUnsure = known !== null && preview === null && outcome === null;

  return {
    step: outcome === null ? open : FileSendStep.SENT,
    preview,
    outcome,
    isJustSent: send.data !== undefined,
    errorText: errorText ?? (isUnsure ? t('chat.fileCard.send.errors.DELIVERY_UNCERTAIN') : null),
    isPending: receipt.isLoading || prepare.isPending || send.isPending,
    check: () => prepare.mutate(),
    confirm: () => (preview === null ? undefined : send.mutate(preview.deliveryId)),
    cancel,
  };
}
