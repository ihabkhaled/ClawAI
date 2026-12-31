import { DEEP_RESEARCH_BPS_PER_WHOLE as BPS_PER_WHOLE } from '../constants/deep-research-allowance.constants';
import {
  DeepResearchJobEnd,
  DeepResearchLineOutcome,
  DeepResearchPriceLineKind,
} from '../enums/deep-research-price-policy.enum';
import {
  type DeepResearchJobPrice,
  type DeepResearchJobPriceInput,
  type DeepResearchPricedLine,
  type DeepResearchPriceLine,
  type DeepResearchPriceTerms,
  type DeepResearchRawPriceTerms,
} from '../types/deep-research-price-policy.types';

function isWholeBps(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

/**
 * The terms of the second price policy, or null when any of them is missing, unreadable or out of range.
 * null means no paid job may start and none may be priced. A margin of 0 is "not set", never "sell at cost".
 */
export function toDeepResearchPriceTerms(
  raw: DeepResearchRawPriceTerms,
): DeepResearchPriceTerms | null {
  const { grossMarginBps, optionGoodResultBps, optionFullPriceBps } = raw;
  const whole = Number(BPS_PER_WHOLE);
  return isWholeBps(grossMarginBps, 1, whole - 1) &&
    isWholeBps(optionFullPriceBps, 0, whole) &&
    isWholeBps(optionGoodResultBps, 0, optionFullPriceBps)
    ? { grossMarginBps, optionGoodResultBps, optionFullPriceBps }
    : null;
}

function costShare(terms: DeepResearchPriceTerms): bigint {
  return BPS_PER_WHOLE - BigInt(terms.grossMarginBps);
}

/** The most work a price can pay for, rounded down. The cap of a whole job, and of each of its lines. */
export function maxCostForPrice(priceMicroUsd: bigint, terms: DeepResearchPriceTerms): bigint {
  return (priceMicroUsd * costShare(terms)) / BPS_PER_WHOLE;
}

/** The price of used work, rounded up. */
function priceOfCost(costMicroUsd: bigint, terms: DeepResearchPriceTerms): bigint {
  const share = costShare(terms);
  return (costMicroUsd * BPS_PER_WHOLE + share - 1n) / share;
}

/** What used work costs the user, never above the ceiling they confirmed. */
export function chargeForCost(
  costMicroUsd: bigint,
  ceilingMicroUsd: bigint,
  terms: DeepResearchPriceTerms,
): bigint {
  const price = priceOfCost(costMicroUsd, terms);
  return price < ceilingMicroUsd ? price : ceilingMicroUsd;
}

/**
 * The used work against `bps` of the line's price: above 0 = worth more, 0 = exactly on the line. Compared in
 * whole numbers before anything is rounded, so one micro-dollar of price is never decided by a rounding.
 */
function usedAgainstShare(
  line: DeepResearchPriceLine,
  bps: number,
  terms: DeepResearchPriceTerms,
): bigint {
  return (
    line.usedCostMicroUsd * BPS_PER_WHOLE * BPS_PER_WHOLE -
    line.priceMicroUsd * BigInt(bps) * costShare(terms)
  );
}

function isGoodResult(line: DeepResearchPriceLine, terms: DeepResearchPriceTerms): boolean {
  return (
    line.kind === DeepResearchPriceLineKind.OPTION &&
    line.ran &&
    usedAgainstShare(line, terms.optionGoodResultBps, terms) >= 0n
  );
}

function overrunOf(line: DeepResearchPriceLine, terms: DeepResearchPriceTerms): bigint {
  const over = line.usedCostMicroUsd - maxCostForPrice(line.priceMicroUsd, terms);
  return over > 0n ? over : 0n;
}

/** Past the line a part pays its full price, in a delivered report and on a cancel, unless its answers failed on us. */
function isPastFullPriceLine(line: DeepResearchPriceLine, terms: DeepResearchPriceTerms): boolean {
  return !line.failedOnUs && usedAgainstShare(line, terms.optionFullPriceBps, terms) > 0n;
}

function outcomeOf(
  line: DeepResearchPriceLine,
  end: DeepResearchJobEnd,
  terms: DeepResearchPriceTerms,
): DeepResearchLineOutcome {
  if (end === DeepResearchJobEnd.OUR_FAULT) return DeepResearchLineOutcome.RETURNED;
  if (!line.ran) return DeepResearchLineOutcome.NOT_RUN;
  // A line that passed its own cap used work worth more than its price: the price is the limit here, also when its
  // answers failed on us. Pricing its use instead would charge more, not less.
  return isPastFullPriceLine(line, terms) || overrunOf(line, terms) > 0n
    ? DeepResearchLineOutcome.FULL_PRICE
    : DeepResearchLineOutcome.PART_USED;
}

function sumOf(amounts: readonly bigint[]): bigint {
  return amounts.reduce((sum, amount) => sum + amount, 0n);
}

/** One base line, no repeated key, real amounts, and prices that fit inside the budget. */
function linesAddUp({ lines, budgetMicroUsd }: DeepResearchJobPriceInput): boolean {
  return (
    lines.filter((line) => line.kind === DeepResearchPriceLineKind.BASE).length === 1 &&
    new Set(lines.map((line) => line.key)).size === lines.length &&
    sumOf(lines.map((line) => line.priceMicroUsd)) <= budgetMicroUsd &&
    lines.every(
      (line) =>
        line.priceMicroUsd > 0n &&
        line.usedCostMicroUsd >= 0n &&
        (line.ran || line.usedCostMicroUsd === 0n),
    )
  );
}

/** What one option shows as its own charge, rounded down; the base line carries what the rounding leaves over. */
function optionCharge(
  line: DeepResearchPriceLine,
  outcome: DeepResearchLineOutcome,
  terms: DeepResearchPriceTerms,
): bigint {
  if (outcome === DeepResearchLineOutcome.FULL_PRICE) return line.priceMicroUsd;
  return outcome === DeepResearchLineOutcome.PART_USED
    ? (line.usedCostMicroUsd * BPS_PER_WHOLE) / costShare(terms)
    : 0n;
}

/**
 * What a job costs the user and what returns, or null when its numbers do not add up (settle nothing, alert).
 *
 * Lines at full price pay their price; the cost of the other lines is added up and turned into a price ONCE.
 * The total never passes the budget, because no line can pay more than its own price. The leftover of the
 * rounding sits on the base line, which can therefore show a few micro-dollars more than its own work or price.
 */
export function priceDeepResearchJob(
  input: DeepResearchJobPriceInput,
): DeepResearchJobPrice | null {
  if (!linesAddUp(input)) return null;
  const { terms, end } = input;
  const lines = input.lines.map((line) => ({ line, outcome: outcomeOf(line, end, terms) }));
  const withOutcome = (wanted: DeepResearchLineOutcome): DeepResearchPriceLine[] =>
    lines.filter(({ outcome }) => outcome === wanted).map(({ line }) => line);
  const fullPrices = withOutcome(DeepResearchLineOutcome.FULL_PRICE).map((l) => l.priceMicroUsd);
  const partCosts = withOutcome(DeepResearchLineOutcome.PART_USED).map((l) => l.usedCostMicroUsd);
  const charged = sumOf(fullPrices) + priceOfCost(sumOf(partCosts), terms);
  const optionsCharged = sumOf(
    lines
      .filter(({ line }) => line.kind === DeepResearchPriceLineKind.OPTION)
      .map(({ line, outcome }) => optionCharge(line, outcome, terms)),
  );
  return {
    chargedMicroUsd: charged,
    refundMicroUsd: input.budgetMicroUsd - charged,
    overrunCostMicroUsd: sumOf(input.lines.map((line) => overrunOf(line, terms))),
    lines: lines.map(({ line, outcome }): DeepResearchPricedLine => ({
      key: line.key,
      outcome,
      chargedMicroUsd:
        line.kind === DeepResearchPriceLineKind.BASE
          ? charged - optionsCharged
          : optionCharge(line, outcome, terms),
      goodResult: isGoodResult(line, terms),
    })),
  };
}
