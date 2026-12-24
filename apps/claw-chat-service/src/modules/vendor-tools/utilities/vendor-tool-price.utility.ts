import {
  VENDOR_CODE_SESSIONS_PER_ANSWER,
  VENDOR_TOOL_WIRE_CALLS_MAX,
} from '../constants/vendor-tool.constants';
import { VendorToolBilling, VendorToolKind } from '../enums/vendor-tool.enums';
import type { ChargeInput, VendorToolCharge, VendorToolRates } from '../types/vendor-tool.types';

export function isRateMicroUsd(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function rateForKind(rates: VendorToolRates, kind: VendorToolKind): number | null {
  const rate =
    kind === VendorToolKind.WEB_SEARCH ? rates.searchCallMicroUsd : rates.codeRunMicroUsd;
  return isRateMicroUsd(rate) ? rate : null;
}

/** The most the user can be charged for one answer: the most calls allowed times the unit price. */
export function holdMicroUsd(unitPrice: number, maxUses: number): number {
  return unitPrice * maxUses;
}

/**
 * The code runs a settlement counts for what the vendor reported. Per use: each one. Per session: one container is
 * billed whatever the number of runs in it, and none when no run happened. Free next to a search: none.
 */
export function billedCodeRuns(billing: VendorToolBilling, reportedRuns: number): number {
  const runs = normaliseCallCount(reportedRuns);
  switch (billing) {
    case VendorToolBilling.FREE_WITH_SEARCH:
      return 0;
    case VendorToolBilling.PER_SESSION:
      return runs > 0 ? VENDOR_CODE_SESSIONS_PER_ANSWER : 0;
    default:
      return runs;
  }
}

/** A vendor-reported count as a whole number the money wire accepts; junk counts as 0, a huge count is cut to the wire cap. */
export function normaliseCallCount(raw: unknown): number {
  return typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0
    ? 0
    : Math.min(Math.floor(raw), VENDOR_TOOL_WIRE_CALLS_MAX);
}

/**
 * What auth-service will settle after an answer (no margin is added here: the row rate is the price). Both counts are charged as reported (a vendor that goes past the cap is still a
 * real cost); the part above the cap is reported as `overrunCalls` so it is logged and the hold can be raised later.
 * A kind with no price row is charged 0 here because the policy never let it run; a reported call on it is an overrun.
 */
export function chargeVendorToolUsage(input: ChargeInput): VendorToolCharge {
  const searchCalls = normaliseCallCount(input.usage.searchCalls);
  const codeRuns = normaliseCallCount(input.usage.codeRuns);
  const searchRate = rateForKind(input.rates, VendorToolKind.WEB_SEARCH);
  const codeRate = rateForKind(input.rates, VendorToolKind.CODE_EXECUTION);
  const searchCost = searchRate === null ? 0 : searchCalls * searchRate;
  const codeCost = codeRate === null ? 0 : codeRuns * codeRate;
  return {
    searchCalls,
    codeRuns,
    costMicroUsd: searchCost + codeCost,
    overrunCalls:
      Math.max(0, searchCalls - Math.max(0, input.maxSearchCalls)) +
      Math.max(0, codeRuns - Math.max(0, input.maxCodeRuns)),
  };
}
