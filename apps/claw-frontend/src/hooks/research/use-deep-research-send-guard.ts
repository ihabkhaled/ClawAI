import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';

import { DEEP_RESEARCH_TOPIC_MIN } from '@/constants/deep-research.constants';
import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchDisclosure } from '@/hooks/research/use-deep-research-disclosure';
import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchFlaggedSend,
  DeepResearchGateView,
  DeepResearchPendingSend,
  DeepResearchPreflight,
  DeepResearchSendCallback,
  DeepResearchSendChoice,
  DeepResearchSendGuard,
  DeepResearchSendGuardParams,
  DeepResearchSendSubject,
  DeepResearchSurfacePreflight,
} from '@/types/deep-research-chat.types';
import type { UseDeepResearchDisclosureReturn } from '@/types/deep-research-disclosure.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import type { ResearchOptions } from '@/types/research.types';
import { buildDeepResearchGate } from '@/utilities/deep-research-chat.utility';
import { scopeFieldsOf } from '@/utilities/deep-research.utility';
import { showToast } from '@/utilities/toast.utility';

const distinctModels = (
  models: Array<{ provider: string; model: string }>,
): Array<{ provider: string; model: string }> => {
  const seen = new Map<string, { provider: string; model: string }>();
  for (const { provider, model } of models) {
    seen.set(`${provider}\u0000${model}`, { provider, model });
  }
  return [...seen.values()];
};

/**
 * The box before a Deep research send: model and allowance warnings (from the server's preflight),
 * and the paid confirmation every time. A double click cannot send twice: a press while the check
 * runs is ignored, and the first confirm drops the held send.
 */
export function useDeepResearchSendGuard({
  selectedModel,
  moreModels,
  knownPreflight,
}: DeepResearchSendGuardParams): DeepResearchSendGuard {
  const { locale, t } = useTranslation();
  const queryClient = useQueryClient();
  const pending = useRef<DeepResearchPendingSend | null>(null);
  const checking = useRef(false);
  const [gate, setGate] = useState<DeepResearchGateView | null>(null);
  const flagged = useRef<DeepResearchFlaggedSend | null>(null);
  const [canRemove, setCanRemove] = useState(false);

  const check = useCallback(
    async (send: DeepResearchSendCallback): Promise<void> => {
      // A check that fails must not block a send the server will judge anyway.
      const asked: DeepResearchPreflight | null =
        (knownPreflight ?? null) !== null || selectedModel === null || moreModels !== undefined
          ? null
          : await deepResearchRepository
              .preflight(selectedModel.provider, selectedModel.model)
              .catch(() => null);
      const preflight = knownPreflight ?? asked;
      const surfacePreflight: DeepResearchSurfacePreflight | null =
        selectedModel === null || moreModels === undefined
          ? null
          : await deepResearchRepository
              .surfacePreflight(distinctModels([selectedModel, ...moreModels]))
              .catch(() => null);
      // Read what the dropdown already fetched; a composer that never offered the entry asks nothing.
      const eligibility = queryClient.getQueryData<DeepResearchEligibility>(
        queryKeys.deepResearch.eligibility(),
      );
      // Read every time: credit and today's limit move. A failed read keeps the allowance's answer.
      const quoteAnswer =
        (eligibility?.allowance ?? null) === null
          ? null
          : await queryClient
              .fetchQuery({
                queryKey: queryKeys.deepResearch.quote(),
                queryFn: () => deepResearchRepository.quote(),
                staleTime: 0,
                retry: false,
              })
              .catch(() => null);
      const view = buildDeepResearchGate({
        quoteAnswer,
        eligibleAllowance: eligibility?.allowance ?? null,
        preflight,
        surfacePreflight,
        locale,
      });
      if (view.kind === DeepResearchGateKind.NONE) {
        send(null);
        return;
      }
      pending.current = { send, priceMicroUsd: view.priceMicroUsd };
      setGate(view);
    },
    [queryClient, selectedModel, moreModels, knownPreflight, locale],
  );

  const openBox = useCallback(
    (send: DeepResearchSendCallback): void => {
      checking.current = true;
      void check(send).finally(() => {
        checking.current = false;
      });
    },
    [check],
  );

  // The privacy warning comes first: the same step the Deep research page takes (ADR-352).
  const privacy = useDeepResearchDisclosure({
    enabled: true,
    onCleared: ({ disclosureConsent }) => {
      const held = flagged.current;
      flagged.current = null;
      if (held === null) {
        return;
      }
      openBox(
        disclosureConsent === undefined
          ? held.send
          : (price, choice) => held.send(price, { ...choice, disclosureConsent }),
      );
    },
    onRedacted: (text) => {
      flagged.current?.subject.onRedacted?.(text);
      flagged.current = null;
    },
    onFailed: (error: unknown) => {
      // The draft stays: nothing was sent.
      flagged.current = null;
      showToast.apiError(error, t('common.error'), { translate: t });
    },
  });
  const { gate: askPrivacy, disclosure: asked } = privacy;
  const isAsking = asked.check !== null;

  const intercept = useCallback(
    (
      research: ResearchOptions,
      send: DeepResearchSendCallback,
      subject: DeepResearchSendSubject,
    ): boolean => {
      if (research.mode !== ResearchMode.DEEP) {
        return false;
      }
      if (checking.current || pending.current !== null || flagged.current !== null) {
        return true;
      }
      // Chosen languages with none ticked, or custom dates with no date: say so, send nothing.
      if (research.scope !== undefined && scopeFieldsOf(research.scope) === null) {
        showToast.error({
          title: t('common.error'),
          description: t('deepResearch.scope.incomplete'),
        });
        return true;
      }
      // The server refuses a shorter question with a validation error nobody can read.
      if (subject.topic.trim().length < DEEP_RESEARCH_TOPIC_MIN) {
        showToast.error({
          title: t('common.error'),
          description: t('validation.tooShort', { min: DEEP_RESEARCH_TOPIC_MIN }),
        });
        return true;
      }
      const eligibility = queryClient.getQueryData<DeepResearchEligibility>(
        queryKeys.deepResearch.eligibility(),
      );
      if (eligibility?.disclosureCheck !== true) {
        openBox(send);
        return true;
      }
      flagged.current = { send, subject };
      setCanRemove(subject.onRedacted !== undefined);
      const focus = subject.focus?.trim();
      askPrivacy({
        topic: subject.topic,
        ...(focus === undefined || focus === '' ? {} : { focus }),
      });
      return true;
    },
    [queryClient, openBox, askPrivacy, t],
  );

  const disclosure = useMemo<UseDeepResearchDisclosureReturn>(
    () => ({
      check: asked.check,
      authorize: asked.authorize,
      remove: asked.remove,
      canRemove,
      close: () => {
        flagged.current = null;
        asked.close();
      },
    }),
    [asked, canRemove],
  );

  const close = useCallback((): void => {
    pending.current = null;
    setGate(null);
  }, []);

  const confirm = useCallback((choice?: DeepResearchSendChoice): void => {
    const held = pending.current;
    pending.current = null;
    setGate(null);
    if (held === null) {
      return;
    }
    // A budget bought in the box is also the price agreed to: the server holds exactly that.
    const agreed = choice?.budgetMicroUsd ?? held.priceMicroUsd;
    if (choice === undefined) {
      held.send(agreed);
    } else {
      held.send(agreed, choice);
    }
  }, []);

  return useMemo(
    () => ({
      gate,
      isOpen: gate !== null || isAsking,
      disclosure,
      intercept,
      confirm,
      close,
    }),
    [gate, isAsking, disclosure, intercept, confirm, close],
  );
}
