import type { HighlightModelRef } from '@claw/shared-types';
import { useMemo } from 'react';

import { NO_HIGHLIGHT_MODEL_CANDIDATES } from '@/constants/highlight-wizard.constants';
import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useParallelModelList } from '@/hooks/chat/use-parallel-model-list';
import { useHighlightModelEligibility } from '@/hooks/highlights/use-highlight-model-eligibility';
import type { TranslateFunction } from '@/types';
import type { HighlightFormPatch, UseHighlightModelStepResult } from '@/types/highlight.types';
import { highlightModelName } from '@/utilities/highlight-format.utility';
import {
  countHighlightVisionPicks,
  eligibleHighlightModelGroups,
} from '@/utilities/highlight-wizard.utility';

/**
 * The same model list Compare uses, narrowed to cloud chat models, then to what the server accepts as
 * a judge for this user (locked when the plan refuses it), and capped by the policy.
 */
export function useHighlightModelStep(
  picks: HighlightModelRef[],
  maxModels: number,
  patch: HighlightFormPatch,
  t: TranslateFunction,
  canAsk: boolean,
): UseHighlightModelStepResult {
  const available = useAvailableModels();
  const candidates = useMemo(
    () => eligibleHighlightModelGroups(available.groupedModels),
    [available.groupedModels],
  );
  // The eligibility check is refused without feature access, so it is not asked then.
  const eligibility = useHighlightModelEligibility(
    canAsk ? candidates : NO_HIGHLIGHT_MODEL_CANDIDATES,
  );
  const { groups } = eligibility;
  const remove = (provider: string, model: string): void =>
    patch({
      models: picks.filter((pick) => pick.provider !== provider || pick.model !== model),
    });
  const list = useParallelModelList({
    groupedModels: groups,
    selectedModels: picks,
    onToggleModel: (provider, model, checked) => {
      if (!checked) {
        remove(provider, model);
      } else if (picks.length < maxModels) {
        patch({ models: [...picks, { provider, model }] });
      }
    },
    lockedLabel: t('chat.modelSelector.notOnPlan'),
  });

  return {
    groups,
    isLoading: available.isLoading || eligibility.isLoading,
    isError: eligibility.isError,
    retry: eligibility.retry,
    query: list.query,
    setQuery: list.setQuery,
    rows: list.rows,
    itemContent: list.itemContent,
    selected: picks.map((pick) => ({
      ...pick,
      label: highlightModelName(
        groups
          .find((group) => group.provider === pick.provider)
          ?.models.find((model) => model.model === pick.model)?.displayName ?? pick.model,
      ),
    })),
    visionCount: countHighlightVisionPicks(groups, picks),
    remove,
  };
}
