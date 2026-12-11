import { useMemo } from 'react';

import { MAX_ADDITIONAL_CHAIN_STEPS } from '@/constants/escalation-chain.constants';
import { useModelSelector } from '@/hooks/chat/use-model-selector';
import type {
  UseEscalationModelPickerParams,
  UseEscalationModelPickerResult,
} from '@/types/component.types';
import { escalationPickerGroups } from '@/utilities/escalation.utility';
import { decodeModelValue } from '@/utilities/model-selector.utility';

/** The "add a model to the chain" use of chat's model picker. */
export function useEscalationModelPicker({
  chainModels,
  onAddModel,
}: UseEscalationModelPickerParams): UseEscalationModelPickerResult {
  const { groups, isLoading } = useModelSelector();

  const pickerGroups = useMemo(
    () => escalationPickerGroups(groups, chainModels),
    [groups, chainModels],
  );

  const handleChange = (value: string | null): void => {
    const decoded = value === null ? null : decodeModelValue(value);
    if (decoded !== null) {
      onAddModel(decoded.provider, decoded.model);
    }
  };

  return {
    groups: pickerGroups,
    isLoading,
    isMaxReached: chainModels.length >= MAX_ADDITIONAL_CHAIN_STEPS,
    handleChange,
  };
}
