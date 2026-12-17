import { useState } from 'react';

import { SUGGESTION_LOOKBACK_MESSAGES } from '@/constants/deep-research-chat.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useSendMessage } from '@/hooks/chat/use-send-message';
import { useDeepResearchOffer } from '@/hooks/research/use-deep-research-offer';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { UseDeepResearchSuggestionReturn } from '@/types/deep-research-chat.types';
import { showToast } from '@/utilities';
import { pickSuggestionQuestion } from '@/utilities/deep-research-chat.utility';

/**
 * AUTO's "Run Deep research on this?" button. Nothing starts until the click. The question is the
 * user message just before the suggestion; the click goes through the same box as the dropdown
 * (warnings, price) and sends it as a Deep research message.
 */
export function useDeepResearchSuggestion(
  threadId: string,
  messageId: string,
): UseDeepResearchSuggestionReturn {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const { sendMessage, isPending } = useSendMessage(threadId, undefined, () => setBusy(false));
  const guard = useDeepResearchSendGuard({ selectedModel: null });
  const offer = useDeepResearchOffer(true);
  const run = (): void => {
    if (busy || isPending) {
      return;
    }
    setBusy(true);
    const clientRequestId = crypto.randomUUID();
    const start =
      (question: string) =>
      (confirmedPriceMicroUsd: number | null): void => {
        sendMessage({
          threadId,
          content: question,
          researchMode: ResearchMode.DEEP,
          clientRequestId,
          ...(confirmedPriceMicroUsd === null
            ? {}
            : { confirmedPaid: true, confirmedPriceMicroUsd }),
        });
      };
    void chatRepository
      .getMessagesPaginated(threadId, messageId, SUGGESTION_LOOKBACK_MESSAGES)
      .then((page) => {
        const question = pickSuggestionQuestion(page.data);
        if (question === null) {
          throw new Error('no question');
        }
        if (!guard.intercept({ mode: ResearchMode.DEEP }, start(question))) {
          start(question)(null);
        }
      })
      .catch(() => {
        setBusy(false);
        showToast.error({
          title: t('common.error'),
          description: t('deepResearchChat.card.loadFailed'),
        });
      });
  };
  return { run, isBusy: busy || isPending, guard, caption: offer.entry };
}
