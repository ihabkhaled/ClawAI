import { type CachedSettingsReader } from '@claw/shared-settings';
import {
  type DeepResearchLimitRange,
  type DeepResearchQuoteLine,
  type DeepResearchTopUpRange,
} from '@claw/shared-types';

import { deepResearchOptionPriceByLine } from '../settings/deep-research-option.settings';
import {
  type DeepResearchLimitInput,
  type DeepResearchOptionSpec,
} from '../types/deep-research-quote.types';

/** The options on sale now: those the search can run and an admin has priced. A price that cannot be read offers none. */
export function offeredOptions(
  reader: CachedSettingsReader,
  specs: readonly DeepResearchOptionSpec[],
): DeepResearchQuoteLine[] {
  return specs.flatMap(({ key, plannedUnits }) => {
    try {
      // oxlint-disable-next-line security/detect-object-injection -- a closed enum names a row of our own table
      const priceMicroUsd = reader.get(deepResearchOptionPriceByLine[key]);
      return priceMicroUsd > 0 ? [{ key, priceMicroUsd, plannedUnits }] : [];
    } catch {
      return [];
    }
  });
}

/** True when every chosen option is on sale at exactly the price and size the person was shown. */
export function matchesOffer(
  chosen: readonly DeepResearchQuoteLine[],
  offered: readonly DeepResearchQuoteLine[],
): boolean {
  return chosen.every((option) =>
    offered.some(
      (offer) =>
        offer.key === option.key &&
        offer.priceMicroUsd === option.priceMicroUsd &&
        offer.plannedUnits === option.plannedUnits,
    ),
  );
}

/**
 * The limits this person can accept now: capped by their credit and by what is left of today's limit. null when not
 * even the smallest one is possible. The suggestion is the smallest, never the whole balance.
 */
export function affordableLimit(input: DeepResearchLimitInput): DeepResearchLimitRange | null {
  const { range, creditAvailableMicroUsd, chargedTodayMicroUsd, dailyChargeCapMicroUsd } = input;
  const leftToday = dailyChargeCapMicroUsd - chargedTodayMicroUsd;
  const room = leftToday < creditAvailableMicroUsd ? leftToday : creditAvailableMicroUsd;
  const max = Math.min(range.maxMicroUsd, Number(room > 0n ? room : 0n));
  return max < range.minMicroUsd
    ? null
    : { minMicroUsd: range.minMicroUsd, maxMicroUsd: max, suggestedMicroUsd: range.minMicroUsd };
}

/** The smallest and largest amount a running job can take now; null when not even the smallest fits. */
export function topUpRangeOf(input: {
  limitMicroUsd: bigint;
  minTopUpMicroUsd: bigint;
  maxBudgetMicroUsd: bigint;
  leftTodayMicroUsd: bigint;
  creditMicroUsd: bigint;
}): DeepResearchTopUpRange | null {
  const { minTopUpMicroUsd } = input;
  const room = [
    input.maxBudgetMicroUsd - input.limitMicroUsd,
    input.leftTodayMicroUsd,
    input.creditMicroUsd,
  ].reduce((least, value) => (value < least ? value : least));
  return room < minTopUpMicroUsd || room <= 0n
    ? null
    : { minMicroUsd: Number(minTopUpMicroUsd), maxMicroUsd: Number(room) };
}
