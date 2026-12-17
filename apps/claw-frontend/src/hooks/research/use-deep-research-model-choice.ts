import { useMemo } from 'react';

import { MODEL_AUTO_VALUE } from '@/constants/chat.constants';
import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useTranslation } from '@/lib/i18n';
import type { UseDeepResearchModelChoiceReturn } from '@/types/deep-research-jobs.types';
import type { DeepResearchFormDraft } from '@/types/deep-research.types';
import {
  decodeModelValue,
  encodeModelValue,
  groupedModelsToPickerGroups,
} from '@/utilities/model-selector.utility';

/**
 * The report model of a Deep research job, chosen in the chat's own picker (rule 71). "My default
 * model" is the pinned first option; the server checks the choice again.
 */
export function useDeepResearchModelChoice(
  model: DeepResearchFormDraft['model'],
  onPick: (model: DeepResearchFormDraft['model']) => void,
): UseDeepResearchModelChoiceReturn {
  const { t } = useTranslation();
  const { groupedModels, isLoading } = useAvailableModels();
  const groups = useMemo(
    () =>
      groupedModelsToPickerGroups(
        groupedModels,
        t('chat.credit.modelBadge'),
        t('chat.modelSelector.notOnPlan'),
      ),
    [groupedModels, t],
  );
  return {
    groups,
    isLoading,
    autoValue: MODEL_AUTO_VALUE,
    value: model === null ? MODEL_AUTO_VALUE : encodeModelValue(model.provider, model.model),
    onChange: (value) => {
      const decoded = value === null || value === MODEL_AUTO_VALUE ? null : decodeModelValue(value);
      onPick(decoded === null ? null : { provider: decoded.provider, model: decoded.model });
    },
  };
}
