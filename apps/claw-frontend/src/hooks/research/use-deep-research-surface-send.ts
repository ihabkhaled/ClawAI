import { useCallback, useMemo } from 'react';

import { NO_MORE_DEEP_RESEARCH_MODELS } from '@/constants/deep-research-chat.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import type { DeepResearchSendChoice } from '@/types/deep-research-chat.types';
import type {
  DeepResearchSurfaceRun,
  UseDeepResearchSurfaceSendParams,
  UseDeepResearchSurfaceSendReturn,
} from '@/types/deep-research-surface.types';
import { deepFocusOf } from '@/utilities/deep-research-chat.utility';

/**
 * The box before a Deep research send on a surface that is not normal chat (Compare, in-thread Compare, the
 * nine labs): the same guard chat uses, then the send with the paid confirmation and one request id per press.
 */
export function useDeepResearchSurfaceSend({
  selectedModel,
  moreModels = NO_MORE_DEEP_RESEARCH_MODELS,
  research,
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
  const { gate, isOpen, confirm, close, intercept } = guard;

  const guardedSend = useCallback(
    (run: DeepResearchSurfaceRun): boolean => {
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
          ...(choice?.smallerReport === true ? { smallerReport: true } : {}),
          ...(choice?.budgetMicroUsd === undefined
            ? {}
            : { budgetMicroUsd: choice.budgetMicroUsd }),
        });
      if (intercept(research, dispatch)) {
        return false;
      }
      dispatch(null);
      return true;
    },
    [intercept, research],
  );

  const deepResearchGate = useMemo(
    () => ({ gate, open: isOpen, onConfirm: confirm, onClose: close }),
    [gate, isOpen, confirm, close],
  );

  return { deepResearchGate, guardedSend };
}
