import { useCallback, useMemo } from 'react';

import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useTranslation } from '@/lib/i18n';
import type { UseRegistryModelFieldReturn } from '@/types/registry-settings-ui.types';
import { groupedModelsToPickerGroups } from '@/utilities/model-selector.utility';
import {
  registryModelIdOf,
  registryModelPickerView,
} from '@/utilities/registry-settings-display.utility';

/** The chat model list for a model-valued setting (rule 71): the stored id is selected, never typed. */
export function useRegistryModelField(
  storedId: string,
  onModelChange: (modelId: string) => void,
): UseRegistryModelFieldReturn {
  const { t } = useTranslation();
  const { groupedModels, isLoading } = useAvailableModels();
  const view = useMemo(
    () =>
      registryModelPickerView(
        groupedModelsToPickerGroups(groupedModels),
        storedId,
        !isLoading && groupedModels.length > 0,
        { group: t('platformModels.unavailableGroup'), tag: t('platformModels.unavailableTag') },
      ),
    [groupedModels, isLoading, storedId, t],
  );
  const onChange = useCallback(
    (pickerValue: string | null): void => {
      const modelId = registryModelIdOf(pickerValue);
      if (modelId !== null) {
        onModelChange(modelId);
      }
    },
    [onModelChange],
  );
  return { t, groups: view.groups, value: view.value, isLoading, onChange };
}
