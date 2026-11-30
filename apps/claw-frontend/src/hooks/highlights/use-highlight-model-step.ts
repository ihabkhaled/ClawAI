import type { HighlightModelRef } from '@claw/shared-types';
import { useMemo } from 'react';

import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useParallelModelList } from '@/hooks/chat/use-parallel-model-list';
import type { TranslateFunction } from '@/types';
import type { HighlightFormPatch, UseHighlightModelStepResult } from '@/types/highlight.types';
import { highlightModelName } from '@/utilities/highlight-format.utility';
import {
  countHighlightVisionPicks,
  eligibleHighlightModelGroups,
} from '@/utilities/highlight-wizard.utility';

/** The same model list Compare uses, narrowed to cloud chat models and capped by the policy. */
export function useHighlightModelStep(
  picks: HighlightModelRef[],
  maxModels: number,
  patch: HighlightFormPatch,
  t: TranslateFunction,
): UseHighlightModelStepResult {
  const available = useAvailableModels();
  const groups = useMemo(
    () => eligibleHighlightModelGroups(available.groupedModels),
    [available.groupedModels],
  );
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
    isLoading: available.isLoading,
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
