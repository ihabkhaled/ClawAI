import { ModelPricingSource } from '@/enums/model-pricing-source.enum';
import { CostClass } from '@/enums/router-models.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ModelCostCatalogRow,
  ModelCostFormErrors,
  ModelCostFormState,
  PublishModelCostRequest,
} from '@/types/model-cost.types';
import {
  buildLongContextState,
  longContextRequestFields,
  resolveLongContextErrors,
} from '@/utilities/model-cost-long-context.utility';
import {
  buildPerUnitState,
  hasPerUnitPrice,
  perUnitRequestFields,
  resolvePerUnitErrors,
} from '@/utilities/model-cost-per-unit.utility';
import {
  dollarsPerMillionToMicroUsd,
  isValidRateInput,
  microUsdToRateInput,
} from '@/utilities/model-cost.utility';

/**
 * True when the row's rates belong to ANOTHER model: routing bills a model nobody
 * priced at a stand-in (the provider's dearest rate). They are what is charged
 * today, but they are not this model's price.
 */
export function isStandInPriceRow(row: ModelCostCatalogRow | null): boolean {
  return row?.pricingSource === ModelPricingSource.PROVIDER_FALLBACK;
}

/**
 * True while a model with no price of its own still lacks the input or output
 * rate. Publishing it like that would pin an empty price as an admin override,
 * which refuses the model and stops automatic sync from ever pricing it.
 */
export function isMissingOwnRates(
  row: ModelCostCatalogRow | null,
  state: ModelCostFormState,
): boolean {
  const hasNoOwnPrice =
    isStandInPriceRow(row) || row?.pricingSource === ModelPricingSource.UNPRICED;
  return (
    hasNoOwnPrice &&
    !hasPerUnitPrice(state.perUnit) &&
    (state.inputDollarsPerMillion.trim() === '' || state.outputDollarsPerMillion.trim() === '')
  );
}

/**
 * Prefills the edit dialog from the model's OWN rates.
 *
 * A stand-in row starts empty. Its numbers are another model's: as editable
 * values, one click on Publish saved them as this model's own price. The cost
 * class is kept, because it is the class gating plan access right now. A model
 * with no price version yet has none: the server derives it from the price.
 */
export function buildModelCostFormState(row: ModelCostCatalogRow | null): ModelCostFormState {
  const own = isStandInPriceRow(row) ? null : row;
  return {
    inputDollarsPerMillion: microUsdToRateInput(own?.inputPerMillionMicroUsd ?? null),
    outputDollarsPerMillion: microUsdToRateInput(own?.outputPerMillionMicroUsd ?? null),
    cachedInputDollarsPerMillion: microUsdToRateInput(own?.cachedInputPerMillionMicroUsd ?? null),
    audioInputDollarsPerMillion: microUsdToRateInput(own?.audioInputPerMillionMicroUsd ?? null),
    cachedAudioInputDollarsPerMillion: microUsdToRateInput(
      own?.cachedAudioInputPerMillionMicroUsd ?? null,
    ),
    longContext: buildLongContextState(own),
    perUnit: buildPerUnitState(own),
    costClass: row === null || row.version === 0 ? null : toCostClass(row.costClass),
  };
}

/**
 * The catalogue sends `costClass` as a plain string because it comes from the
 * shared rate contract, not from this app's enum. An unrecognised value falls
 * back to STANDARD rather than being trusted into a Select that would then
 * render an empty trigger.
 */
export function toCostClass(value: string | undefined): CostClass {
  const known = Object.values(CostClass).find((member) => member === value);
  return known ?? CostClass.STANDARD;
}

export function resolveModelCostFormErrors(
  state: ModelCostFormState,
  t: TranslateFunction,
): ModelCostFormErrors {
  const inputInvalid = !isValidRateInput(state.inputDollarsPerMillion);
  const outputInvalid = !isValidRateInput(state.outputDollarsPerMillion);
  // A price with only one side is not a price: cost cannot be bounded from
  // input alone, so the publish DTO rejects a half-filled pair. Enforced here
  // as well, next to the field, rather than as an unattached 400.
  const inputEmpty = state.inputDollarsPerMillion.trim() === '';
  const outputEmpty = state.outputDollarsPerMillion.trim() === '';
  const halfPriced = inputEmpty !== outputEmpty;
  return {
    inputDollarsPerMillion: resolveRateError(inputInvalid, halfPriced, t),
    outputDollarsPerMillion: resolveRateError(outputInvalid, halfPriced, t),
    cachedInputDollarsPerMillion: isValidRateInput(state.cachedInputDollarsPerMillion)
      ? null
      : t('adminModelCosts.form.invalidRate'),
    audioInputDollarsPerMillion: isValidRateInput(state.audioInputDollarsPerMillion)
      ? null
      : t('adminModelCosts.form.invalidRate'),
    cachedAudioInputDollarsPerMillion: isValidRateInput(state.cachedAudioInputDollarsPerMillion)
      ? null
      : t('adminModelCosts.form.invalidRate'),
    longContext: resolveLongContextErrors(state.longContext, t),
    perUnit: resolvePerUnitErrors(state.perUnit, t),
  };
}

function resolveRateError(
  isInvalid: boolean,
  isHalfPriced: boolean,
  t: TranslateFunction,
): string | null {
  if (isInvalid) {
    return t('adminModelCosts.form.invalidRate');
  }
  return isHalfPriced ? t('adminModelCosts.form.pairRequired') : null;
}

export function isModelCostFormValid(errors: ModelCostFormErrors): boolean {
  return (
    errors.inputDollarsPerMillion === null &&
    errors.outputDollarsPerMillion === null &&
    errors.cachedInputDollarsPerMillion === null &&
    errors.audioInputDollarsPerMillion === null &&
    errors.cachedAudioInputDollarsPerMillion === null &&
    Object.values(errors.longContext).every((error) => error === null) &&
    Object.values(errors.perUnit).every((error) => error === null)
  );
}

export function buildPublishModelCostRequest(
  row: ModelCostCatalogRow | null,
  state: ModelCostFormState,
  t: TranslateFunction,
): PublishModelCostRequest | null {
  if (
    row === null ||
    isMissingOwnRates(row, state) ||
    !isModelCostFormValid(resolveModelCostFormErrors(state, t))
  ) {
    return null;
  }
  return {
    provider: row.provider,
    modelKey: row.modelKey,
    inputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(state.inputDollarsPerMillion),
    outputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(state.outputDollarsPerMillion),
    cachedInputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(state.cachedInputDollarsPerMillion),
    audioInputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(state.audioInputDollarsPerMillion),
    cachedAudioInputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(
      state.cachedAudioInputDollarsPerMillion,
    ),
    ...longContextRequestFields(state.longContext),
    ...perUnitRequestFields(row, state.perUnit),
    ...(state.costClass === null ? {} : { costClass: state.costClass }),
  };
}
