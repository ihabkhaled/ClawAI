import {
  AFFORDABILITY_PERIOD_DAYS_MAX,
  AFFORDABILITY_TOKENS_MAX,
} from '@/constants/plan-affordability.constants';
import { AffordabilityOverrideMode } from '@/enums';
import type {
  AffordabilityOverrides,
  AffordabilityRule,
  AffordabilityRuleDraft,
} from '@/types/plan-affordability.types';

const BPS_PER_PERCENT = 100;

/** `PROVIDER/bare-model`, the spelling the server stores an override under. */
export function affordabilityModelKey(provider: string, model: string): string {
  const bare = model
    .trim()
    .toLowerCase()
    .replace(/^models\//u, '')
    .replace(/:cloud$/u, '');
  return `${provider.trim().toUpperCase()}/${bare}`;
}

export function overrideModeOf(
  overrides: AffordabilityOverrides,
  entry: string,
): AffordabilityOverrideMode {
  if (overrides.hide.includes(entry)) {
    return AffordabilityOverrideMode.HIDE;
  }
  return overrides.show.includes(entry)
    ? AffordabilityOverrideMode.SHOW
    : AffordabilityOverrideMode.AUTOMATIC;
}

/** The lists with one class or model moved to a mode. An entry is never in both. */
export function withOverride(
  overrides: AffordabilityOverrides,
  entry: string,
  mode: AffordabilityOverrideMode,
): AffordabilityOverrides {
  const show = overrides.show.filter((value) => value !== entry);
  const hide = overrides.hide.filter((value) => value !== entry);
  return {
    show: mode === AffordabilityOverrideMode.SHOW ? [...show, entry] : show,
    hide: mode === AffordabilityOverrideMode.HIDE ? [...hide, entry] : hide,
  };
}

/** The typed fields the preview cannot use. A blank field is fine: it keeps the saved value. */
export function invalidDraftFields(
  draft: AffordabilityRuleDraft,
): (keyof AffordabilityRuleDraft)[] {
  const rule = draftToRule(draft);
  const used = {
    tokens: rule.tokens !== undefined && rule.tokens <= AFFORDABILITY_TOKENS_MAX,
    inputShare: rule.inputShareBps !== undefined,
    periodDays: rule.periodDays !== undefined && rule.periodDays <= AFFORDABILITY_PERIOD_DAYS_MAX,
  };
  return (Object.keys(used) as (keyof AffordabilityRuleDraft)[]).filter(
    (field) => draft[field].trim() !== '' && !used[field],
  );
}

/** The numbers typed into the preview form; a blank or wrong field keeps the saved value. */
export function draftToRule(draft: AffordabilityRuleDraft): Partial<AffordabilityRule> {
  const rule: Partial<AffordabilityRule> = {};
  const tokens = Number(draft.tokens);
  const share = Number(draft.inputShare);
  const days = Number(draft.periodDays);
  if (draft.tokens.trim() !== '' && Number.isInteger(tokens) && tokens >= 1) {
    rule.tokens = tokens;
  }
  if (draft.inputShare.trim() !== '' && share >= 0 && share <= BPS_PER_PERCENT) {
    rule.inputShareBps = Math.round(share * BPS_PER_PERCENT);
  }
  if (draft.periodDays.trim() !== '' && Number.isInteger(days) && days >= 1) {
    rule.periodDays = days;
  }
  return rule;
}
