// The per-unit prices: one picture, second, character, search or tool call, in integer micro-USD.
// routing-service takes each as a number (set), null (clear) or absent (keep the replaced version's).

import { MODEL_COST_PER_UNIT_FIELDS } from '@/constants/model-cost-per-unit.constants';
import type { ModelCostPerUnitField } from '@/enums/model-cost-per-unit-field.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ModelCostCatalogRow,
  ModelCostPerUnitErrors,
  ModelCostPerUnitState,
  PublishModelCostRequest,
} from '@/types/model-cost.types';
import {
  dollarsPerMillionToMicroUsd,
  isValidRateInput,
  microUsdToRateInput,
} from '@/utilities/model-cost.utility';

type PerUnitRequestFields = Pick<PublishModelCostRequest, ModelCostPerUnitField>;

export function buildPerUnitState(row: ModelCostCatalogRow | null): ModelCostPerUnitState {
  return {
    imagePerUnitMicroUsd: microUsdToRateInput(row?.imagePerUnitMicroUsd ?? null),
    videoPerUnitMicroUsd: microUsdToRateInput(row?.videoPerUnitMicroUsd ?? null),
    audioPerUnitMicroUsd: microUsdToRateInput(row?.audioPerUnitMicroUsd ?? null),
    ttsPerCharacterMicroUsd: microUsdToRateInput(row?.ttsPerCharacterMicroUsd ?? null),
    searchCallPerUnitMicroUsd: microUsdToRateInput(row?.searchCallPerUnitMicroUsd ?? null),
    toolCallPerUnitMicroUsd: microUsdToRateInput(row?.toolCallPerUnitMicroUsd ?? null),
  };
}

export function resolvePerUnitErrors(
  state: ModelCostPerUnitState,
  t: TranslateFunction,
): ModelCostPerUnitErrors {
  const invalid = t('adminModelCosts.form.invalidRate');
  return {
    imagePerUnitMicroUsd: isValidRateInput(state.imagePerUnitMicroUsd) ? null : invalid,
    videoPerUnitMicroUsd: isValidRateInput(state.videoPerUnitMicroUsd) ? null : invalid,
    audioPerUnitMicroUsd: isValidRateInput(state.audioPerUnitMicroUsd) ? null : invalid,
    ttsPerCharacterMicroUsd: isValidRateInput(state.ttsPerCharacterMicroUsd) ? null : invalid,
    searchCallPerUnitMicroUsd: isValidRateInput(state.searchCallPerUnitMicroUsd) ? null : invalid,
    toolCallPerUnitMicroUsd: isValidRateInput(state.toolCallPerUnitMicroUsd) ? null : invalid,
  };
}

/** True when the operator typed at least one per-unit price. */
export function hasPerUnitPrice(state: ModelCostPerUnitState): boolean {
  return MODEL_COST_PER_UNIT_FIELDS.some(({ field }) => state[field].trim() !== '');
}

/**
 * A typed field is sent as its micro-USD. An emptied field is sent as null only when the row
 * showed the field was known, so it clears a real price; for an older routing-service that does
 * not send the field it is left out, so a publish cannot wipe a price the form never saw.
 */
export function perUnitRequestFields(
  row: ModelCostCatalogRow | null,
  state: ModelCostPerUnitState,
): PerUnitRequestFields {
  const fields: PerUnitRequestFields = {};
  for (const { field } of MODEL_COST_PER_UNIT_FIELDS) {
    const typed = dollarsPerMillionToMicroUsd(state[field]);
    if (typed !== null) {
      fields[field] = typed;
    } else if (row?.[field] !== undefined) {
      fields[field] = null;
    }
  }
  return fields;
}
