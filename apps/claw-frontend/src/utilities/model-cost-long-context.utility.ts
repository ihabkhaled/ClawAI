// The long-prompt price tier: over a token threshold the whole request bills at its own rates.
// routing-service takes input and output together; a threshold without them (or the reverse) would
// be a tier that never applies, so the form requires all three together and keeps cached optional.

import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ModelCostCatalogRow,
  ModelCostLongContextErrors,
  ModelCostLongContextState,
  PublishModelCostRequest,
} from '@/types/model-cost.types';
import {
  dollarsPerMillionToMicroUsd,
  isValidRateInput,
  microUsdToRateInput,
} from '@/utilities/model-cost.utility';

/** routing-service's bound on the threshold (a token count, never 0). */
const MAX_THRESHOLD_TOKENS = 1_000_000_000;
const THRESHOLD_PATTERN = /^\d{1,10}$/u;

export function buildLongContextState(row: ModelCostCatalogRow | null): ModelCostLongContextState {
  const threshold = row?.longContextThresholdTokens ?? null;
  return {
    thresholdTokens: threshold === null ? '' : String(threshold),
    inputDollarsPerMillion: microUsdToRateInput(row?.longContextInputPerMillionMicroUsd ?? null),
    cachedInputDollarsPerMillion: microUsdToRateInput(
      row?.longContextCachedInputPerMillionMicroUsd ?? null,
    ),
    outputDollarsPerMillion: microUsdToRateInput(row?.longContextOutputPerMillionMicroUsd ?? null),
  };
}

function parseThreshold(text: string): number | null {
  const trimmed = text.trim();
  if (!THRESHOLD_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return parsed >= 1 && parsed <= MAX_THRESHOLD_TOKENS ? parsed : null;
}

function isTierTyped(state: ModelCostLongContextState): boolean {
  return Object.values(state).some((value) => value.trim() !== '');
}

function rateError(text: string, isRequired: boolean, t: TranslateFunction): string | null {
  if (!isValidRateInput(text)) {
    return t('adminModelCosts.form.invalidRate');
  }
  return isRequired && text.trim() === '' ? t('featureAccess.longContext.allThree') : null;
}

export function resolveLongContextErrors(
  state: ModelCostLongContextState,
  t: TranslateFunction,
): ModelCostLongContextErrors {
  const isTyped = isTierTyped(state);
  const needsThreshold = isTyped && parseThreshold(state.thresholdTokens) === null;
  return {
    thresholdTokens: needsThreshold ? t('featureAccess.longContext.thresholdInvalid') : null,
    inputDollarsPerMillion: rateError(state.inputDollarsPerMillion, isTyped, t),
    cachedInputDollarsPerMillion: rateError(state.cachedInputDollarsPerMillion, false, t),
    outputDollarsPerMillion: rateError(state.outputDollarsPerMillion, isTyped, t),
  };
}

export function longContextRequestFields(
  state: ModelCostLongContextState,
): Pick<
  PublishModelCostRequest,
  | 'longContextThresholdTokens'
  | 'longContextInputPerMillionMicroUsd'
  | 'longContextCachedInputPerMillionMicroUsd'
  | 'longContextOutputPerMillionMicroUsd'
> {
  return {
    longContextThresholdTokens: parseThreshold(state.thresholdTokens),
    longContextInputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(state.inputDollarsPerMillion),
    longContextCachedInputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(
      state.cachedInputDollarsPerMillion,
    ),
    longContextOutputPerMillionMicroUsd: dollarsPerMillionToMicroUsd(state.outputDollarsPerMillion),
  };
}
