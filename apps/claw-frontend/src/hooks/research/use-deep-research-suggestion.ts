import { useMemo, useState } from 'react';

import { SUGGESTION_LOOKBACK_MESSAGES } from '@/constants/deep-research-chat.constants';
import { DEEP_RESEARCH_EMPTY_SCOPE } from '@/constants/deep-research.constants';
import { RoutingMode } from '@/enums';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useSendMessage } from '@/hooks/chat/use-send-message';
import { useDeepResearchOffer } from '@/hooks/research/use-deep-research-offer';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type {
  DeepResearchPreflight,
  DeepResearchSendChoice,
  UseDeepResearchSuggestionReturn,
} from '@/types/deep-research-chat.types';
import { showToast } from '@/utilities';
import { resolveChatLimitNotice } from '@/utilities/chat-limit-notice.utility';
import { chosenWriter, pickSuggestionQuestion } from '@/utilities/deep-research-chat.utility';
import { researchScopeOf, scopeFieldsOf } from '@/utilities/deep-research.utility';

/**
 * AUTO's "Run Deep research on this?" button. Nothing starts until the click. The question is the
 * user message just before the suggestion; the click goes through the same box as the dropdown
 * (warnings, price) and sends it as a Deep research message.
 */
export function useDeepResearchSuggestion(
  threadId: string,
  messageId: string,
  answeredBy: { provider: string | null; model: string | null } = { provider: null, model: null },
  checked: DeepResearchPreflight | null = null,
): UseDeepResearchSuggestionReturn {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const { sendMessage, isPending, error } = useSendMessage(threadId, undefined, () =>
    setBusy(false),
  );
  // AUTO picked no model for the user, so the model that wrote the answer is the one checked and the one
  // that writes the report: the warning and the writer are always the same model. Unknown: no warning.
  // The check chat-service attached names the model that would write: that one first, the answering one if absent.
  const provider = checked?.provider ?? answeredBy.provider;
  const model = checked?.model ?? answeredBy.model;
  const writer = useMemo(
    () =>
      typeof provider === 'string' && typeof model === 'string'
        ? { provider, model, displayName: model }
        : null,
    [provider, model],
  );
  const guard = useDeepResearchSendGuard({ selectedModel: writer, knownPreflight: checked });
  const offer = useDeepResearchOffer(true);
  const [scope, setScope] = useState(DEEP_RESEARCH_EMPTY_SCOPE);
  const run = (): void => {
    // An incomplete choice goes to the guard too: it says what is missing, and nothing gets busy.
    if (busy || isPending) {
      return;
    }
    if (scopeFieldsOf(scope) === null) {
      guard.intercept({ mode: ResearchMode.DEEP, scope }, () => {}, { topic: '' });
      return;
    }
    setBusy(true);
    const clientRequestId = crypto.randomUUID();
    const start =
      (question: string) =>
      (confirmedPriceMicroUsd: number | null, choice?: DeepResearchSendChoice): void => {
        sendMessage({
          threadId,
          content: question,
          researchMode: ResearchMode.DEEP,
          clientRequestId,
          ...researchScopeOf({ scope }),
          ...(chosenWriter(writer, choice) === null
            ? {}
            : {
                routingMode: RoutingMode.MANUAL_MODEL,
                provider: chosenWriter(writer, choice)?.provider,
                model: chosenWriter(writer, choice)?.model,
                modelDisplayName: chosenWriter(writer, choice)?.model,
              }),
          ...(choice?.smallerReport === true ? { smallerReport: true } : {}),
          ...(choice?.disclosureConsent === undefined
            ? {}
            : { disclosureConsent: choice.disclosureConsent }),
          ...(confirmedPriceMicroUsd === null
            ? {}
            : { confirmedPaid: true, confirmedPriceMicroUsd }),
          ...(choice?.budgetMicroUsd === undefined
            ? {}
            : { budgetMicroUsd: choice.budgetMicroUsd }),
          ...(choice?.deepResearchOptions === undefined
            ? {}
            : { deepResearchOptions: choice.deepResearchOptions }),
        });
      };
    void chatRepository
      .getMessagesPaginated(threadId, messageId, SUGGESTION_LOOKBACK_MESSAGES)
      .then((page) => {
        const question = pickSuggestionQuestion(page.data);
        if (question === null) {
          throw new Error('no question');
        }
        const asked = { topic: question };
        if (guard.intercept({ mode: ResearchMode.DEEP, scope }, start(question), asked)) {
          // A box is open now, and closing it sends nothing: the button must work again.
          setBusy(false);
          return;
        }
        start(question)(null);
      })
      .catch(() => {
        setBusy(false);
        showToast.error({
          title: t('common.error'),
          description: t('deepResearchChat.card.loadFailed'),
        });
      });
  };
  return {
    run,
    isBusy: busy || isPending,
    guard,
    caption: offer.entry,
    isUnavailable: offer.isUnavailable,
    limitNotice: resolveChatLimitNotice(error),
    scope,
    changeScope: (patch) => setScope((current) => ({ ...current, ...patch })),
  };
}
