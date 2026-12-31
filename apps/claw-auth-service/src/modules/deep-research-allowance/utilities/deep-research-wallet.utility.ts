import {
  type DeepResearchLineFacts,
  type DeepResearchMoneyView,
  type DeepResearchOptionCap,
  DeepResearchPriceLineKey,
  type DeepResearchQuoteLine,
  DeepResearchSettleCause,
} from '@claw/shared-types';

import { DeepResearchAdmissionState } from '../../../generated/prisma';
import { DEEP_RESEARCH_BPS_PER_WHOLE } from '../constants/deep-research-allowance.constants';
import { DEEP_RESEARCH_WALLET_PRICE_FORMULA } from '../constants/deep-research-price-policy.constants';
import {
  DeepResearchJobEnd,
  DeepResearchLineOutcome,
  DeepResearchPriceLineKind,
  DeepResearchSettleReason,
} from '../enums/deep-research-price-policy.enum';
import {
  type DeepResearchPriceLine,
  type DeepResearchPriceTerms,
} from '../types/deep-research-price-policy.types';
import { type DeepResearchPriceRule } from '../types/deep-research-price-rule.types';
import {
  type DeepResearchFrozenColumns,
  type DeepResearchFrozenRow,
  type DeepResearchLineEnd,
  type DeepResearchMoneyFacts,
  type DeepResearchNewLine,
  type DeepResearchStoredLine,
  type DeepResearchWalletEnd,
  type DeepResearchWalletFacts,
} from '../types/deep-research-wallet.types';
import {
  chargeForCost,
  maxCostForPrice,
  priceDeepResearchJob,
  toDeepResearchPriceTerms,
} from './deep-research-price-policy.utility';

/**
 * The accepted limit as price lines: each option at its own price and the rest for the job itself. null when they do
 * not fit: an option repeated, priced at nothing or named as the base, or options that leave nothing to search with.
 */
export function splitIntoLines(
  budgetMicroUsd: bigint,
  options: readonly DeepResearchQuoteLine[],
): DeepResearchNewLine[] | null {
  const lines = options.map((option) => ({
    lineKey: option.key as string,
    priceMicroUsd: BigInt(option.priceMicroUsd),
    plannedUnits: option.plannedUnits,
  }));
  const keys = new Set(lines.map((line) => line.lineKey));
  const base = lines.reduce((left, line) => left - line.priceMicroUsd, budgetMicroUsd);
  const fits =
    keys.size === lines.length &&
    !keys.has(DeepResearchPriceLineKey.BASE) &&
    lines.every((line) => line.priceMicroUsd > 0n) &&
    base > 0n;
  // How many searches the job itself plans is only known once it runs.
  return fits
    ? [{ lineKey: DeepResearchPriceLineKey.BASE, priceMicroUsd: base, plannedUnits: 0 }, ...lines]
    : null;
}

/** Copied to the row when the job starts: a settings change never reaches a job that is running. */
export function freezeTerms(
  budgetMicroUsd: bigint,
  rule: DeepResearchPriceRule,
): DeepResearchFrozenColumns {
  return {
    budgetMicroUsd,
    priceFormula: DEEP_RESEARCH_WALLET_PRICE_FORMULA,
    grossMarginBps: rule.grossMarginBps,
    maxCostMicroUsd: maxCostForPrice(budgetMicroUsd, rule),
    acceptedCeilingMicroUsd: budgetMicroUsd,
    refundThresholdBps: rule.optionGoodResultBps,
    fullPriceBps: rule.optionFullPriceBps,
    successCoverageBps: rule.successCoverageBps,
  };
}

function frozenTermsOf(row: DeepResearchFrozenRow): DeepResearchPriceTerms | null {
  return toDeepResearchPriceTerms({
    grossMarginBps: row.grossMarginBps,
    optionGoodResultBps: row.refundThresholdBps,
    optionFullPriceBps: row.fullPriceBps,
  });
}

/** The most a job may spend for a whole budget, by the terms frozen on its row; null when they cannot be read. */
export function maxCostOfTotal(row: DeepResearchFrozenRow, totalMicroUsd: bigint): bigint | null {
  const terms = frozenTermsOf(row);
  return terms === null || row.budgetMicroUsd === null
    ? null
    : maxCostForPrice(totalMicroUsd, terms);
}

/** The most each option may spend: its own price less the margin, never money of the job itself or of another. */
export function optionCapsOf(
  row: DeepResearchFrozenRow,
  stored: ReadonlyArray<Pick<DeepResearchStoredLine, 'lineKey' | 'priceMicroUsd'>>,
): DeepResearchOptionCap[] {
  const terms = frozenTermsOf(row);
  if (terms === null) return [];
  return stored
    .filter((line) => line.lineKey !== DeepResearchPriceLineKey.BASE)
    .map((line) => ({
      key: line.lineKey as DeepResearchPriceLineKey,
      maxCostMicroUsd: Number(maxCostForPrice(line.priceMicroUsd, terms)),
    }));
}

/** At or under the frozen success line: too little of the counted work got an answer. Nothing counted = not our failure. */
function isLowCoverage(lines: readonly DeepResearchLineFacts[], successBps: number): boolean {
  const sum = (pick: (line: DeepResearchLineFacts) => number): bigint =>
    lines.reduce((total, line) => total + BigInt(pick(line)), 0n);
  const counted = sum((line) => line.countedUnits);
  const done = sum((line) => line.doneUnits);
  return counted > 0n && done * DEEP_RESEARCH_BPS_PER_WHOLE <= counted * BigInt(successBps);
}

function reasonOf(facts: DeepResearchWalletFacts, successBps: number): DeepResearchSettleReason {
  if (facts.cause === DeepResearchSettleCause.CANCELLED_BY_OWNER) {
    return DeepResearchSettleReason.CANCELLED_BY_OWNER;
  }
  return isLowCoverage(facts.lines, successBps)
    ? DeepResearchSettleReason.LOW_COVERAGE
    : DeepResearchSettleReason.DELIVERED;
}

function jobEndOf(reason: DeepResearchSettleReason): DeepResearchJobEnd {
  switch (reason) {
    case DeepResearchSettleReason.CANCELLED_BY_OWNER:
      return DeepResearchJobEnd.CANCELLED_BY_OWNER;
    case DeepResearchSettleReason.LOW_COVERAGE:
      return DeepResearchJobEnd.OUR_FAULT;
    default:
      return DeepResearchJobEnd.DELIVERED;
  }
}

/** An option of a delivered report whose every unit failed gave its owner nothing: priced as if it never ran. */
function failedEntirely(facts: DeepResearchLineFacts, end: DeepResearchJobEnd): boolean {
  return (
    end === DeepResearchJobEnd.DELIVERED &&
    facts.key !== DeepResearchPriceLineKey.BASE &&
    facts.countedUnits > 0 &&
    facts.doneUnits === 0
  );
}

/**
 * Too few answers arrived for this part to be charged in full: the whole job is at or under its success line, or none of
 * the part's own units was answered. The cost of a failed call is never in the facts; this also covers the reading and
 * writing done around searches that failed.
 */
function failedOnUs(
  own: DeepResearchLineFacts | undefined,
  reported: ReadonlyMap<string, DeepResearchLineFacts>,
  successBps: number,
): boolean {
  const noneAnswered = own !== undefined && own.countedUnits > 0 && own.doneUnits === 0;
  return noneAnswered || isLowCoverage([...reported.values()], successBps);
}

function toPriceLine(
  stored: Pick<DeepResearchStoredLine, 'lineKey' | 'priceMicroUsd'>,
  reported: ReadonlyMap<string, DeepResearchLineFacts>,
  job: { toppedUpMicroUsd: bigint; end: DeepResearchJobEnd; successBps: number },
): DeepResearchPriceLine {
  const facts = reported.get(stored.lineKey);
  const isBase = stored.lineKey === DeepResearchPriceLineKey.BASE;
  // An option nobody reported never ran: its price returns.
  const counts = facts !== undefined && !failedEntirely(facts, job.end);
  return {
    key: stored.lineKey,
    kind: isBase ? DeepResearchPriceLineKind.BASE : DeepResearchPriceLineKind.OPTION,
    priceMicroUsd: priceOfLine(stored, job.toppedUpMicroUsd),
    usedCostMicroUsd: counts ? BigInt(facts.usedCostMicroUsd) : 0n,
    ran: counts && facts.ran,
    failedOnUs: failedOnUs(facts, reported, job.successBps),
  };
}

/** The reported lines by key, or null: the base is missing, a key is unknown or repeated, or more was done than counted. */
function factsByKey(
  stored: ReadonlyArray<Pick<DeepResearchStoredLine, 'lineKey'>>,
  facts: readonly DeepResearchLineFacts[],
): Map<string, DeepResearchLineFacts> | null {
  const known = new Set(stored.map((line) => line.lineKey));
  const byKey = new Map(facts.map((line) => [line.key as string, line]));
  const sound =
    byKey.size === facts.length &&
    byKey.has(DeepResearchPriceLineKey.BASE) &&
    facts.every((line) => known.has(line.key) && line.doneUnits <= line.countedUnits);
  return sound ? byKey : null;
}

/**
 * What a job under the wallet rule keeps and what each line came to, or null when the row or the facts do not add up:
 * the caller then settles nothing and the job stays owed.
 *
 * A cancel by the owner keeps the price of the work used and is never compensated. The job itself, and each option, keeps
 * its whole price past the full-price line, delivered or cancelled, unless too few answers arrived. A delivered report at
 * or under the success line keeps nothing.
 */
export function endOfWalletJob(input: {
  row: DeepResearchFrozenRow;
  stored: readonly DeepResearchStoredLine[];
  toppedUpMicroUsd: bigint;
  facts: DeepResearchWalletFacts;
}): DeepResearchWalletEnd | null {
  const { row, stored, toppedUpMicroUsd, facts } = input;
  const terms = frozenTermsOf(row);
  const reported = factsByKey(stored, facts.lines);
  if (
    terms === null ||
    reported === null ||
    row.budgetMicroUsd === null ||
    row.successCoverageBps === null
  ) {
    return null;
  }
  const settleReason = reasonOf(facts, row.successCoverageBps);
  const end = jobEndOf(settleReason);
  const job = { toppedUpMicroUsd, end, successBps: row.successCoverageBps };
  const lines = stored.map((line) => toPriceLine(line, reported, job));
  const price = priceDeepResearchJob({
    budgetMicroUsd: row.budgetMicroUsd + toppedUpMicroUsd,
    terms,
    end,
    lines,
  });
  if (price === null) return null;
  return {
    keepMicroUsd: price.chargedMicroUsd,
    settleReason,
    cancelledAt:
      settleReason === DeepResearchSettleReason.CANCELLED_BY_OWNER ? facts.cancelledAt : null,
    overrunCostMicroUsd: price.overrunCostMicroUsd,
    lines: price.lines.map((priced, index): DeepResearchLineEnd => {
      const fact = reported.get(priced.key);
      return {
        lineKey: priced.key,
        // The real cost, also of an option the user does not pay for: the platform carries it.
        usedCostMicroUsd: BigInt(fact?.usedCostMicroUsd ?? 0),
        ran: fact?.ran ?? false,
        usedMicroUsd: usedPriceOf(lines.at(index), terms),
        doneUnits: fact?.doneUnits ?? 0,
        chargedMicroUsd: priced.chargedMicroUsd,
      };
    }),
  };
}

function usedPriceOf(
  line: DeepResearchPriceLine | undefined,
  terms: DeepResearchPriceTerms,
): bigint {
  return line === undefined ? 0n : chargeForCost(line.usedCostMicroUsd, line.priceMicroUsd, terms);
}

/** A top-up pays for more of the job itself; an option keeps the price it was accepted at. */
function priceOfLine(
  line: Pick<DeepResearchStoredLine, 'lineKey' | 'priceMicroUsd'>,
  toppedUpMicroUsd: bigint,
): bigint {
  return (
    line.priceMicroUsd + (line.lineKey === DeepResearchPriceLineKey.BASE ? toppedUpMicroUsd : 0n)
  );
}

/** The money of a job whose settlement moved: what was charged and what came back. */
function settledView(
  limit: bigint,
  returned: bigint,
  stored: readonly DeepResearchStoredLine[],
  toppedUpMicroUsd: bigint,
): DeepResearchMoneyView {
  return {
    limitMicroUsd: Number(limit),
    usedMicroUsd: Number(limit - returned),
    heldMicroUsd: 0,
    leftMicroUsd: 0,
    lines: stored.map((line) => ({
      key: line.lineKey as DeepResearchPriceLineKey,
      priceMicroUsd: Number(priceOfLine(line, toppedUpMicroUsd)),
      usedMicroUsd: Number(line.usedMicroUsd ?? 0n),
      plannedUnits: line.plannedUnits,
      doneUnits: line.doneUnits ?? 0,
      chargedInFull: (line.chargedMicroUsd ?? 0n) >= priceOfLine(line, toppedUpMicroUsd),
    })),
    final: {
      chargedMicroUsd: Number(limit - returned),
      returnedMicroUsd: Number(returned),
    },
  };
}

/**
 * What the owner of a job sees about its money, at the price they pay; null when it cannot be worked out. Neither the
 * margin nor a vendor cost is in it. While a refund is still moving the job has no final figures yet.
 */
export function moneyViewOf(input: {
  row: DeepResearchFrozenRow & {
    state: DeepResearchAdmissionState;
    refundedMicroUsd: bigint | null;
  };
  stored: readonly DeepResearchStoredLine[];
  toppedUpMicroUsd: bigint;
  facts: DeepResearchMoneyFacts;
}): DeepResearchMoneyView | null {
  const { row, stored, toppedUpMicroUsd, facts } = input;
  const terms = frozenTermsOf(row);
  if (terms === null || row.budgetMicroUsd === null || row.successCoverageBps === null) return null;
  const limit = row.budgetMicroUsd + toppedUpMicroUsd;
  const over = row.state !== DeepResearchAdmissionState.ACTIVE;
  if (over && row.refundedMicroUsd !== null) {
    return settledView(limit, row.refundedMicroUsd, stored, toppedUpMicroUsd);
  }
  const reported = factsByKey(stored, facts.lines);
  if (reported === null) return null;
  const job = {
    toppedUpMicroUsd,
    end: DeepResearchJobEnd.DELIVERED,
    successBps: row.successCoverageBps,
  };
  const lines = stored.map((line) => toPriceLine(line, reported, job));
  const outcomes = priceDeepResearchJob({
    budgetMicroUsd: limit,
    terms,
    end: DeepResearchJobEnd.DELIVERED,
    lines,
  });
  if (outcomes === null) return null;
  const cost = lines.reduce((sum, line) => sum + line.usedCostMicroUsd, 0n);
  const used = chargeForCost(cost, limit, terms);
  const committed = chargeForCost(cost + BigInt(facts.heldCostMicroUsd), limit, terms);
  return {
    limitMicroUsd: Number(limit),
    usedMicroUsd: Number(used),
    heldMicroUsd: Number(committed - used),
    leftMicroUsd: Number(limit - committed),
    lines: stored.map((line, index) => ({
      key: line.lineKey as DeepResearchPriceLineKey,
      priceMicroUsd: Number(lines.at(index)?.priceMicroUsd ?? line.priceMicroUsd),
      usedMicroUsd: Number(usedPriceOf(lines.at(index), terms)),
      plannedUnits: line.plannedUnits,
      doneUnits: reported.get(line.lineKey)?.doneUnits ?? 0,
      chargedInFull: outcomes.lines.at(index)?.outcome === DeepResearchLineOutcome.FULL_PRICE,
    })),
    final: null,
    ...(row.state === DeepResearchAdmissionState.ACTIVE
      ? { cancelNow: cancelNowOf({ row, stored, toppedUpMicroUsd, facts }, limit) }
      : {}),
  };
}

/** What the owner's cancel would keep and return now: the very function that settles a cancel, moving nothing. */
function cancelNowOf(
  input: Parameters<typeof moneyViewOf>[0],
  limit: bigint,
): DeepResearchMoneyView['cancelNow'] {
  const end = endOfWalletJob({
    ...input,
    facts: {
      cause: DeepResearchSettleCause.CANCELLED_BY_OWNER,
      lines: input.facts.lines,
      cancelledAt: null,
    },
  });
  if (end === null) return null;
  const returned = limit > end.keepMicroUsd ? limit - end.keepMicroUsd : 0n;
  return {
    chargedMicroUsd: Number(limit - returned),
    returnedMicroUsd: Number(returned),
  };
}
