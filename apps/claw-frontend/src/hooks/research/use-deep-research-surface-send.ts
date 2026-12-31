import { useCallback, useMemo } from 'react';

import { NO_MORE_DEEP_RESEARCH_MODELS } from '@/constants/deep-research-chat.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import type {
  DeepResearchSendChoice,
  DeepResearchSendSubject,
} from '@/types/deep-research-chat.types';
import type {
  DeepResearchSurfaceRun,
  UseDeepResearchSurfaceSendParams,
  UseDeepResearchSurfaceSendReturn,
} from '@/types/deep-research-surface.types';
import { deepFocusOf } from '@/utilities/deep-research-chat.utility';
import { researchScopeOf } from '@/utilities/deep-research.utility';

/**
 * The box before a Deep research send on a surface that is not normal chat (Compare, in-thread Compare, the
 * nine labs): the same guard chat uses, then the send with the paid confirmation and one request id per press.
 */
export function useDeepResearchSurfaceSend({
  selectedModel,
  moreModels = NO_MORE_DEEP_RESEARCH_MODELS,
  research,
  onFocusRedacted,
}: UseDeepResearchSurfaceSendParams): UseDeepResearchSurfaceSendReturn {
  const provider = selectedModel?.provider;
  const model = selectedModel?.model;
  const guardModel = useMemo(
    () =>
      provider === undefined || model === undefined
        ? null
        : { provider, model, displayName: model },
    [provider, model],
  );
  const guard = useDeepResearchSendGuard({ selectedModel: guardModel, moreModels });
  const { gate, isOpen, confirm, close, intercept, disclosure } = guard;

  const guardedSend = useCallback(
    (run: DeepResearchSurfaceRun, subject: DeepResearchSendSubject): boolean => {
      const isDeep = research.mode === ResearchMode.DEEP;
      const clientRequestId = isDeep ? crypto.randomUUID() : null;
      const focus = isDeep ? deepFocusOf(research) : undefined;
      const dispatch = (
        confirmedPriceMicroUsd: number | null,
        choice?: DeepResearchSendChoice,
      ): void =>
        run({
          ...(clientRequestId === null ? {} : { clientRequestId }),
          ...(confirmedPriceMicroUsd === null
            ? {}
            : { confirmedPaid: true, confirmedPriceMicroUsd }),
          ...(focus === undefined ? {} : { focus }),
          ...(isDeep ? researchScopeOf(research) : {}),
          ...(choice?.smallerReport === true ? { smallerReport: true } : {}),
          ...(choice?.disclosureConsent === undefined
            ? {}
            : { disclosureConsent: choice.disclosureConsent }),
          ...(choice?.budgetMicroUsd === undefined
            ? {}
            : { budgetMicroUsd: choice.budgetMicroUsd }),
          ...(choice?.deepResearchOptions === undefined
            ? {}
            : { deepResearchOptions: choice.deepResearchOptions }),
        });
      const held: DeepResearchSendSubject = {
        topic: subject.topic,
        ...(focus === undefined ? {} : { focus }),
        ...(subject.onRedacted === undefined
          ? {}
          : {
              onRedacted: (text) => {
                subject.onRedacted?.(text);
                if (text.focus !== null) {
                  onFocusRedacted?.(text.focus);
                }
              },
            }),
      };
      if (intercept(research, dispatch, held)) {
        return false;
      }
      dispatch(null);
      return true;
    },
    [intercept, research, onFocusRedacted],
  );

  const deepResearchGate = useMemo(
    () => ({ gate, open: isOpen, onConfirm: confirm, onClose: close, disclosure }),
    [gate, isOpen, confirm, close, disclosure],
  );

  return { deepResearchGate, guardedSend };
}
