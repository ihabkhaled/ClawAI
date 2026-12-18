import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';

import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchGateView,
  DeepResearchPendingSend,
  DeepResearchPreflight,
  DeepResearchSendCallback,
  DeepResearchSendChoice,
  DeepResearchSendGuard,
  DeepResearchSendGuardParams,
  DeepResearchSurfacePreflight,
} from '@/types/deep-research-chat.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import type { ResearchOptions } from '@/types/research.types';
import { buildDeepResearchGate } from '@/utilities/deep-research-chat.utility';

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
  const { locale } = useTranslation();
  const queryClient = useQueryClient();
  const pending = useRef<DeepResearchPendingSend | null>(null);
  const checking = useRef(false);
  const [gate, setGate] = useState<DeepResearchGateView | null>(null);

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
      const view = buildDeepResearchGate({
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

  const intercept = useCallback(
    (research: ResearchOptions, send: DeepResearchSendCallback): boolean => {
      if (research.mode !== ResearchMode.DEEP) {
        return false;
      }
      if (checking.current || pending.current !== null) {
        return true;
      }
      checking.current = true;
      void check(send).finally(() => {
        checking.current = false;
      });
      return true;
    },
    [check],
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
    () => ({ gate, isOpen: gate !== null, intercept, confirm, close }),
    [gate, intercept, confirm, close],
  );
}
