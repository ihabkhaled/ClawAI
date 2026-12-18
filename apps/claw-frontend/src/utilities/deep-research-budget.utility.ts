import type {
  DeepResearchBudgetChoice,
  DeepResearchBudgetTerms,
} from '@/types/deep-research-chat.types';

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
  const marginBps = typeof raw['marginBps'] === 'number' ? raw['marginBps'] : null;
  if (
    minMicroUsd === null ||
    maxMicroUsd === null ||
    defaultMicroUsd === null ||
    marginBps === null ||
    minMicroUsd > maxMicroUsd
  ) {
    return null;
  }
  return { minMicroUsd, maxMicroUsd, defaultMicroUsd, marginBps };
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
  const choice = {
    minMicroUsd: terms.minMicroUsd,
    maxMicroUsd,
    initialMicroUsd: 0,
    marginBps: terms.marginBps,
  };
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

/** The service fee as a percent, for example 1060 becomes "10.6%". */
export const feePercentText = (marginBps: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
    marginBps / 10_000,
  );

/** A `?budget=` value from the billing card: a whole number of micro-USD, or null. */
export function budgetFromQuery(value: string | null): number | null {
  if (value === null || !/^\d{1,9}$/u.test(value)) {
    return null;
  }
  return wholeNumber(Number(value));
}
