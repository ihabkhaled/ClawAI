import { useCallback, useState } from 'react';

import type { ModelCostPerUnitField } from '@/enums/model-cost-per-unit-field.enum';
import type { CostClass } from '@/enums/router-models.enum';
import { useTranslation } from '@/lib/i18n';
import type {
  ModelCostCatalogRow,
  ModelCostFormState,
  ModelCostLongContextState,
  PublishModelCostRequest,
  UseModelCostFormResult,
} from '@/types/model-cost.types';
import {
  buildModelCostFormState,
  buildPublishModelCostRequest,
  isMissingOwnRates,
  isModelCostFormValid,
  resolveModelCostFormErrors,
} from '@/utilities/model-cost-form.utility';

/**
 * The edit dialog's fields.
 *
 * Seeded ONCE from the row, so the component that renders it must be keyed on
 * the model — reopening the dialog on a different model would otherwise show
 * the previous model's rates and publish them under the new key.
 */
export function useModelCostForm(row: ModelCostCatalogRow | null): UseModelCostFormResult {
  const { t } = useTranslation();
  const [state, setState] = useState<ModelCostFormState>(() => buildModelCostFormState(row));

  const setInputDollarsPerMillion = useCallback((value: string): void => {
    setState((previous) => ({ ...previous, inputDollarsPerMillion: value }));
  }, []);

  const setOutputDollarsPerMillion = useCallback((value: string): void => {
    setState((previous) => ({ ...previous, outputDollarsPerMillion: value }));
  }, []);

  const setCachedInputDollarsPerMillion = useCallback((value: string): void => {
    setState((previous) => ({ ...previous, cachedInputDollarsPerMillion: value }));
  }, []);

  const setAudioInputDollarsPerMillion = useCallback((value: string): void => {
    setState((previous) => ({ ...previous, audioInputDollarsPerMillion: value }));
  }, []);

  const setCachedAudioInputDollarsPerMillion = useCallback((value: string): void => {
    setState((previous) => ({ ...previous, cachedAudioInputDollarsPerMillion: value }));
  }, []);

  const setCostClass = useCallback((value: CostClass): void => {
    setState((previous) => ({ ...previous, costClass: value }));
  }, []);

  const setLongContext = useCallback(
    (field: keyof ModelCostLongContextState, value: string): void => {
      setState((previous) => ({
        ...previous,
        longContext: { ...previous.longContext, [field]: value },
      }));
    },
    [],
  );

  const setPerUnit = useCallback((field: ModelCostPerUnitField, value: string): void => {
    setState((previous) => ({
      ...previous,
      perUnit: { ...previous.perUnit, [field]: value },
    }));
  }, []);

  const errors = resolveModelCostFormErrors(state, t);
  const isValid = isModelCostFormValid(errors) && !isMissingOwnRates(row, state);

  const buildRequest = useCallback(
    (): PublishModelCostRequest | null => buildPublishModelCostRequest(row, state, t),
    [row, state, t],
  );

  return {
    state,
    errors,
    isValid,
    setInputDollarsPerMillion,
    setOutputDollarsPerMillion,
    setCachedInputDollarsPerMillion,
    setAudioInputDollarsPerMillion,
    setCachedAudioInputDollarsPerMillion,
    setCostClass,
    setLongContext,
    setPerUnit,
    buildRequest,
  };
}
