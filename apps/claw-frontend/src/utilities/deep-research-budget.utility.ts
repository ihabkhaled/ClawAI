import type {
  DeepResearchPriceLineKey,
  DeepResearchQuote,
  DeepResearchQuoteLine,
} from '@claw/shared-types';

import { DEEP_RESEARCH_PRICE_LINE_KEYS } from '@/constants/deep-research-money.constants';
import type {
  DeepResearchBudgetChoice,
  DeepResearchBudgetTerms,
} from '@/types/deep-research-chat.types';
import type { DeepResearchOptionsChoice } from '@/types/deep-research-jobs.types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const wholeNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;

/** The server's picker terms; null for anything unreadable, so an older server keeps the flat price. */
export function budgetTermsOf(raw: unknown): DeepResearchBudgetTerms | null {
  if (!isRecord(raw)) {
    return null;
  }
  const minMicroUsd = wholeNumber(raw['minMicroUsd']);
  const maxMicroUsd = wholeNumber(raw['maxMicroUsd']);
  const defaultMicroUsd = wholeNumber(raw['defaultMicroUsd']);
  if (
    minMicroUsd === null ||
    maxMicroUsd === null ||
    defaultMicroUsd === null ||
    minMicroUsd > maxMicroUsd
  ) {
    return null;
  }
  return { minMicroUsd, maxMicroUsd, defaultMicroUsd };
}

/** Keeps a budget inside the picker's range. */
export const clampBudget = (choice: DeepResearchBudgetChoice, value: number): number =>
  Math.min(choice.maxMicroUsd, Math.max(choice.minMicroUsd, Math.round(value)));

/**
 * What the person may pick: the server's range, cut at the credit they have (a budget is held from
 * credit). Null when the credit does not reach the smallest budget: the no-credit refusal then shows.
 * `wanted` is a preselected amount (the billing card's choice); it falls back to the server default.
 */
export function budgetChoiceOf(
  terms: DeepResearchBudgetTerms | null | undefined,
  creditAvailableMicroUsd: number,
  wanted?: number | null,
): DeepResearchBudgetChoice | null {
  if (terms === null || terms === undefined) {
    return null;
  }
  const maxMicroUsd = Math.min(terms.maxMicroUsd, Math.floor(creditAvailableMicroUsd));
  if (maxMicroUsd < terms.minMicroUsd) {
    return null;
  }
  const choice = { minMicroUsd: terms.minMicroUsd, maxMicroUsd, initialMicroUsd: 0 };
  return { ...choice, initialMicroUsd: clampBudget(choice, wanted ?? terms.defaultMicroUsd) };
}

/** The amount shown: what the person dragged to, unless the box reopened on a new start value. */
export function pickedBudgetOf(
  picked: { start: number; value: number } | null,
  choice: DeepResearchBudgetChoice | undefined,
): number {
  if (choice === undefined) {
    return 0;
  }
  return picked !== null && picked.start === choice.initialMicroUsd
    ? picked.value
    : choice.initialMicroUsd;
}

/** A `?budget=` value from the billing card: a whole number of micro-USD, or null. */
export function budgetFromQuery(value: string | null): number | null {
  if (value === null || !/^\d{1,9}$/u.test(value)) {
    return null;
  }
  return wholeNumber(Number(value));
}

/**
 * What can be ticked. Extras are paid inside the budget, so each one raises the smallest budget by its
 * price; one that would pass the largest budget is disabled. Null when there is nothing to offer.
 */
export function optionsChoiceOf(
  quote: DeepResearchQuote | null | undefined,
  picked: readonly DeepResearchPriceLineKey[],
): Omit<DeepResearchOptionsChoice, 'toggle'> | null {
  if (!quote || quote.limit.minMicroUsd > quote.limit.maxMicroUsd) {
    return null;
  }
  const { maxMicroUsd } = quote.limit;
  const offered = quote.options.filter((line) => line.key in DEEP_RESEARCH_PRICE_LINE_KEYS);
  if (offered.length === 0) {
    return null;
  }
  let minMicroUsd = quote.limit.minMicroUsd;
  const chosen: DeepResearchQuoteLine[] = [];
  for (const line of offered) {
    if (picked.includes(line.key) && minMicroUsd + line.priceMicroUsd <= maxMicroUsd) {
      chosen.push(line);
      minMicroUsd += line.priceMicroUsd;
    }
  }
  const rows = offered.map((line) => {
    const checked = chosen.includes(line);
    return {
      ...line,
      checked,
      disabled: !checked && minMicroUsd + line.priceMicroUsd > maxMicroUsd,
    };
  });
  return { rows, chosen, minMicroUsd, maxMicroUsd };
}
