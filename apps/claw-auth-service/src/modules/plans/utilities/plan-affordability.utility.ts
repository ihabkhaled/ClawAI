import {
  MEDIA_ADAPTER_PRICE_CONNECTORS,
  mediaPriceConnector,
  modelMatchKey,
} from '@claw/shared-utilities';
import { ALL_MODELS_HIDDEN_KEY } from '@claw/shared-constants';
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

/** Micro-USD of one million tokens at the rule's input and output mix; null when the price is unreadable. */
export function blendedPerMillionMicroUsd(
  price: ModelTokenPrice,
  inputShareBps: number,
): number | null {
  const { inputPerMillionMicroUsd: input, outputPerMillionMicroUsd: output } = price;
  return input === null || output === null
    ? null
    : (input * inputShareBps + output * (AFFORDABILITY_BPS_WHOLE - inputShareBps)) /
        AFFORDABILITY_BPS_WHOLE;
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

/** Every name a model can be asked for: its price connector and that connector's media adapters. */
export function modelKeysOf(
  models: ReadonlyArray<Pick<HiddenPlanModel, 'provider' | 'model'>>,
): string[] {
  const keys = models.flatMap(({ provider, model }) => {
    const connector = mediaPriceConnector(provider.toUpperCase());
    const aliases = [...MEDIA_ADAPTER_PRICE_CONNECTORS]
      .filter(([, target]) => target === connector)
      .map(([alias]) => alias);
    return [connector, ...aliases].map((name) => modelMatchKey(name, model));
  });
  return [...new Set(keys)];
}

/** Is this model named on an entitlements key list? */
export function isModelListed(
  keys: readonly string[] | undefined,
  provider: string,
  model: string,
): boolean {
  return keys?.includes(modelMatchKey(provider, model)) ?? false;
}

/** Is this model on a `hiddenModels` list, by its own key or because the list hides everything? */
export function isModelHidden(
  hiddenModels: readonly string[] | undefined,
  provider: string,
  model: string,
): boolean {
  return (
    hiddenModels?.includes(ALL_MODELS_HIDDEN_KEY) === true ||
    isModelListed(hiddenModels, provider, model)
  );
}

/** Would the price list decide anything for this plan? A budget needs prices, a hidden class needs the class. */
export function isUndecidedWithoutPrices(facts: AffordabilityPlanFacts): boolean {
  return (
    (!facts.isTopPlan && facts.monthlyBudgetMicroUsd !== null) ||
    facts.hide.some((entry) => !entry.includes('/'))
  );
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

/** The plan's credit for the period plus what the user bought. Without a plan amount, only what they bought. */
function usableCreditMicroUsd(facts: AffordabilityPlanFacts, rule: AffordabilityRule): number {
  const plan =
    ((facts.monthlyBudgetMicroUsd ?? 0) * rule.periodDays) / AFFORDABILITY_DAYS_PER_MONTH;
  return plan + Math.max(0, facts.boughtCreditMicroUsd);
}

/** Tokens this credit buys: none while the price is unreadable, no end of them when the model is free. */
function affordableTokensOf(
  price: ModelTokenPrice,
  creditMicroUsd: number,
  rule: AffordabilityRule,
): number {
  const blended = blendedPerMillionMicroUsd(price, rule.inputShareBps);
  if (blended === null) {
    return 0;
  }
  return blended <= 0
    ? Number.POSITIVE_INFINITY
    : Math.floor((creditMicroUsd * AFFORDABILITY_TOKENS_PER_MILLION) / blended);
}

/** Does the bought credit, without the plan's own, buy the rule's tokens of this model? */
function boughtCreditCovers(
  facts: AffordabilityPlanFacts,
  price: ModelTokenPrice,
  rule: AffordabilityRule,
): boolean {
  return affordableTokensOf(price, Math.max(0, facts.boughtCreditMicroUsd), rule) >= rule.tokens;
}

function isOutsideClasses(facts: AffordabilityPlanFacts, price: ModelTokenPrice): boolean {
  return facts.allowedCostClasses !== null && !facts.allowedCostClasses.includes(price.costClass);
}

/**
 * The models outside a cost-class plan's classes that bought credit opens (ADR-350): the bought credit alone buys
 * enough tokens, so a tiny top-up opens nothing, and no administrator forced the model or its class off. A class list
 * only keeps models a plan cannot pay for off it, and here the user pays; an allow-list or a deny-all plan is an
 * administrator's choice and stays shut.
 */
export function creditUnlockedModels(
  facts: AffordabilityPlanFacts,
  prices: readonly ModelTokenPrice[],
  rule: AffordabilityRule,
): ModelTokenPrice[] {
  if (facts.boughtCreditMicroUsd <= 0 || facts.allowedCostClasses === null) {
    return [];
  }
  const hide = new Set(facts.hide.map(normaliseOverride));
  return prices.filter(
    (price) =>
      isOutsideClasses(facts, price) &&
      !hide.has(price.costClass) &&
      !hide.has(normaliseOverride(`${price.provider}/${price.model}`)) &&
      boughtCreditCovers(facts, price, rule),
  );
}

/**
 * The priced models the plan's own credit hides and the bought credit shows again (ADR-350). They are open only
 * because of bought credit, exactly like a model opened outside the classes, so no automatic pick may use one.
 * Inside the plan's classes the two credits count together; outside them the bought credit must be enough alone.
 */
export function modelsShownByBoughtCredit(
  facts: AffordabilityPlanFacts,
  prices: readonly ModelTokenPrice[],
  rule: AffordabilityRule,
): ModelTokenPrice[] {
  if (facts.boughtCreditMicroUsd <= 0) {
    return [];
  }
  const keysOf = (models: readonly HiddenPlanModel[]): Set<string> =>
    new Set(models.map(({ provider, model }) => normaliseOverride(`${provider}/${model}`)));
  const without = keysOf(hiddenModelsForPlan({ ...facts, boughtCreditMicroUsd: 0 }, prices, rule));
  const stillHidden = keysOf(hiddenModelsForPlan(facts, prices, rule));
  return prices.filter((price) => {
    const key = normaliseOverride(`${price.provider}/${price.model}`);
    return (
      without.has(key) &&
      !stillHidden.has(key) &&
      (!isOutsideClasses(facts, price) || boughtCreditCovers(facts, price, rule))
    );
  });
}

/**
 * The models a plan does not show (ADR-350). Order: hidden by model, shown by model, hidden by class, shown by
 * class, the top plan, then the budget rule: the plan's credit for the period plus the credit the user bought. Bought
 * credit is a balance, not a monthly amount, so the period does not scale it, and it never undoes an admin's hide.
 */
export function hiddenModelsForPlan(
  facts: AffordabilityPlanFacts,
  prices: readonly ModelTokenPrice[],
  rule: AffordabilityRule,
): HiddenPlanModel[] {
  const show = new Set(facts.show.map(normaliseOverride));
  const hide = new Set(facts.hide.map(normaliseOverride));
  const budget = facts.monthlyBudgetMicroUsd === null ? null : usableCreditMicroUsd(facts, rule);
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
    const affordableTokens = affordableTokensOf(price, budget, rule);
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
