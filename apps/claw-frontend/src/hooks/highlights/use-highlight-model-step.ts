import type { HighlightModelRef } from '@claw/shared-types';
import { useMemo, useState } from 'react';

import { NO_HIGHLIGHT_MODEL_CANDIDATES } from '@/constants/highlight-wizard.constants';
import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useParallelModelList } from '@/hooks/chat/use-parallel-model-list';
import { useHighlightModelEligibility } from '@/hooks/highlights/use-highlight-model-eligibility';
import type { TranslateFunction } from '@/types';
import type { HighlightFormPatch, UseHighlightModelStepResult } from '@/types/highlight.types';
import { keepSeeingModelGroups } from '@/utilities/highlight-eligibility.utility';
import { highlightModelName } from '@/utilities/highlight-format.utility';
import {
  countHighlightVisionPicks,
  eligibleHighlightModelGroups,
} from '@/utilities/highlight-wizard.utility';
import { modelSeesImages } from '@/utilities/media-capabilities.utility';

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
  const [seeingOnly, setSeeingOnly] = useState(false);
  // Only the list is narrowed: the picks and their counts keep reading every model.
  const listed = useMemo(
    () => (seeingOnly ? keepSeeingModelGroups(groups) : groups),
    [groups, seeingOnly],
  );
  const remove = (provider: string, model: string): void =>
    patch({
      models: picks.filter((pick) => pick.provider !== provider || pick.model !== model),
    });
  // Judged only against an answered list: while it loads, no pick is called unavailable.
  const isJudged = !available.isLoading && !eligibility.isLoading && groups.length > 0;
  const list = useParallelModelList({
    groupedModels: listed,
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
    isPartial: eligibility.isPartial,
    retry: eligibility.retry,
    query: list.query,
    setQuery: list.setQuery,
    rows: list.rows,
    itemContent: list.itemContent,
    selected: picks.map((pick) => {
      const known = groups
        .find((group) => group.provider === pick.provider)
        ?.models.find((model) => model.model === pick.model);
      return {
        ...pick,
        label: highlightModelName(known?.displayName ?? pick.model),
        seesImages: known !== undefined && modelSeesImages(known),
        isUnavailable: isJudged && (known === undefined || known.isLocked === true),
      };
    }),
    seeingOnly,
    toggleSeeingOnly: () => setSeeingOnly((current) => !current),
    visionCount: countHighlightVisionPicks(groups, picks),
    remove,
  };
}
