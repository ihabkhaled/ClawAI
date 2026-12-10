import { useCallback, useMemo, useState } from 'react';

import {
  ASSISTANT_MODEL_FORM_DEFAULTS,
  ASSISTANT_ROLE_PICKER_RULES,
} from '@/constants/smart-router-admin.constants';
import { AssistantModelNeed } from '@/enums/assistant-model-need.enum';
import { useAvailableModels } from '@/hooks/chat/use-available-models';
import type {
  AssistantModelInput,
  UseAssistantModelAddFormResult,
} from '@/types/smart-router-admin.types';
import {
  assistantModelFromPickerValue,
  assistantModelPickerGroups,
} from '@/utilities/assistant-model-picker.utility';

/** Local form state for adding one assistant-model candidate, picked from the
 * same model list chat uses, so a name that does not exist cannot be typed. */
export function useAssistantModelAddForm(role: string): UseAssistantModelAddFormResult {
  const [modelValue, setModelValue] = useState<string | null>(null);
  const { groupedModels, isLoading } = useAvailableModels();

  const modelGroups = useMemo(
    () =>
      assistantModelPickerGroups(
        groupedModels,
        ASSISTANT_ROLE_PICKER_RULES[role] ?? { need: AssistantModelNeed.Text },
      ),
    [groupedModels, role],
  );

  const buildInput = useCallback((): AssistantModelInput | null => {
    const picked = modelValue === null ? null : assistantModelFromPickerValue(modelValue);
    if (picked === null) {
      return null;
    }
    return {
      ...picked,
      enabled: true,
      timeoutMs: ASSISTANT_MODEL_FORM_DEFAULTS.timeoutMs,
      maxTokens: ASSISTANT_MODEL_FORM_DEFAULTS.maxTokens,
    };
  }, [modelValue]);

  const reset = useCallback((): void => setModelValue(null), []);

  return {
    modelGroups,
    modelValue,
    selectModel: setModelValue,
    isLoadingModels: isLoading,
    buildInput,
    reset,
  };
}
