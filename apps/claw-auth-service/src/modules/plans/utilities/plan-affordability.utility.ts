import {
  MEDIA_ADAPTER_PRICE_CONNECTORS,
  mediaPriceConnector,
  modelMatchKey,
} from '@claw/shared-utilities';
import {
  type AffordabilityPlanFacts,
  type AffordabilityRule,
  type HiddenPlanModel,
  type ModelTokenPrice,
} from '../types/plan-affordability.types';
import {
  AFFORDABILITY_BPS_WHOLE,
  AFFORDABILITY_DAYS_PER_MONTH,
  AFFORDABILITY_TOKENS_PER_MILLION,
} from '../constants/plan-affordability.constants';

/** Micro-USD of one million tokens at the rule's input and output mix. */
export function blendedPerMillionMicroUsd(price: ModelTokenPrice, inputShareBps: number): number {
  return (
    (price.inputPerMillionMicroUsd * inputShareBps +
      price.outputPerMillionMicroUsd * (AFFORDABILITY_BPS_WHOLE - inputShareBps)) /
    AFFORDABILITY_BPS_WHOLE
  );
}

/** `PROVIDER/model` under the name its price is stored under; a cost class stays as it is. */
export function normaliseOverride(entry: string): string {
  const slash = entry.indexOf('/');
  return slash < 0
    ? entry
    : modelMatchKey(
        mediaPriceConnector(entry.slice(0, slash).toUpperCase()),
        entry.slice(slash + 1),
      );
}

/** Every name a hidden model can be asked for: its price connector and that connector's media adapters. */
export function hiddenModelKeysOf(hidden: readonly HiddenPlanModel[]): string[] {
  const keys = hidden.flatMap(({ provider, model }) => {
    const connector = mediaPriceConnector(provider.toUpperCase());
    const aliases = [...MEDIA_ADAPTER_PRICE_CONNECTORS]
      .filter(([, target]) => target === connector)
      .map(([alias]) => alias);
    return [connector, ...aliases].map((name) => modelMatchKey(name, model));
  });
  return [...new Set(keys)];
}

/** A model hidden by name with no price row has no cost class. */
function unpricedHidden(
  hide: ReadonlySet<string>,
  listed: readonly HiddenPlanModel[],
): HiddenPlanModel[] {
  const known = new Set(
    listed.map((entry) => normaliseOverride(`${entry.provider}/${entry.model}`)),
  );
  return [...hide]
    .filter((entry) => entry.includes('/') && !known.has(entry))
    .map((entry) => ({
      provider: entry.slice(0, entry.indexOf('/')),
      model: entry.slice(entry.indexOf('/') + 1),
      costClass: '',
      affordableTokens: null,
    }));
}

/**
 * The models a plan does not show (ADR-350). Order: hidden by model, shown by model, hidden by class, shown by
 * class, the top plan, then the budget rule.
 */
export function hiddenModelsForPlan(
  facts: AffordabilityPlanFacts,
  prices: readonly ModelTokenPrice[],
  rule: AffordabilityRule,
): HiddenPlanModel[] {
  const show = new Set(facts.show.map(normaliseOverride));
  const hide = new Set(facts.hide.map(normaliseOverride));
  const budget =
    facts.monthlyBudgetMicroUsd === null
      ? null
      : (facts.monthlyBudgetMicroUsd * rule.periodDays) / AFFORDABILITY_DAYS_PER_MONTH;
  const hidden: HiddenPlanModel[] = [];
  for (const price of prices) {
    const key = normaliseOverride(`${price.provider}/${price.model}`);
    const base = { provider: price.provider, model: price.model, costClass: price.costClass };
    if (hide.has(key) || (!show.has(key) && hide.has(price.costClass))) {
      hidden.push({ ...base, affordableTokens: null });
      continue;
    }
    if (show.has(key) || show.has(price.costClass) || facts.isTopPlan || budget === null) {
      continue;
    }
    const blended = blendedPerMillionMicroUsd(price, rule.inputShareBps);
    if (blended <= 0) {
      continue;
    }
    const affordableTokens = Math.floor((budget * AFFORDABILITY_TOKENS_PER_MILLION) / blended);
    if (affordableTokens < rule.tokens) {
      hidden.push({ ...base, affordableTokens });
    }
  }
  return [...hidden, ...unpricedHidden(hide, hidden)];
}

/** Credit is `monthly minor units x bps` in micro-USD; a plan with none is judged by its cost ceiling. */
export function monthlyBudgetMicroUsd(
  monthlyBaseMinor: number,
  creditPercentBps: number,
  ceilingMicroUsd: bigint | null,
): number | null {
  const credit = monthlyBaseMinor * creditPercentBps;
  if (credit > 0) {
    return credit;
  }
  return ceilingMicroUsd === null ? null : Number(ceilingMicroUsd);
}
