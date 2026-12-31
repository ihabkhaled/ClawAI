import { useQuery } from '@tanstack/react-query';

import { QUERY_POLL_LIVE_MS, QUERY_STALE_SESSION_MS } from '@/constants/query-policy.constants';
import { AnswerPicturesState } from '@/enums/answer-pictures-state.enum';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PictureCardsProps, UseAnswerPicturesReturn } from '@/types/answer-pictures.types';
import { isWithinWindow, readStoredPictures } from '@/utilities/answer-pictures.utility';

/**
 * The picture cards of one answer (ADR-359). A finished row is read from the message itself; only a fresh
 * answer without one asks the server, which makes the cards once. Asking again stops when they are done or
 * when the server itself would give the work up.
 */
export function useAnswerPictures({
  message,
  metadata,
}: PictureCardsProps): UseAnswerPicturesReturn {
  const { t } = useTranslation();
  const { data: settings } = useQuery({
    queryKey: queryKeys.answerPictures.settings(),
    queryFn: () => chatRepository.getAnswerPicturesSettings(),
    staleTime: QUERY_STALE_SESSION_MS,
    retry: false,
  });
  const isOn = settings?.enabled === true;
  const stored = readStoredPictures(metadata);
  const { data: asked } = useQuery({
    queryKey: queryKeys.answerPictures.answer(message.id),
    queryFn: () => chatRepository.openAnswerPictures(message.id),
    enabled:
      isOn &&
      stored === null &&
      isWithinWindow(message.createdAt, settings.windowMinutes, Date.now()),
    staleTime: Infinity,
    retry: false,
    refetchInterval: ({ state }) =>
      state.data?.state === AnswerPicturesState.WORKING &&
      state.dataUpdateCount * QUERY_POLL_LIVE_MS < (settings?.workMaxSeconds ?? 0) * 1000
        ? QUERY_POLL_LIVE_MS
        : false,
  });
  return { t, items: isOn ? ((stored ?? asked)?.items ?? []) : [] };
}
