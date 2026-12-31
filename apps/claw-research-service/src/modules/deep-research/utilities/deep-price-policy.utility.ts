import type { Prisma } from '../../../generated/prisma';
import {
  DEEP_BASE_PRICE_POLICY,
  DEEP_IMPLEMENTED_PRICE_POLICIES,
} from '../constants/deep-price-policy.constants';

/** True when this image can run the job's price rule; a job without a version follows the old rule. */
export function implementsPricePolicy(version: number | null): boolean {
  return version === null || DEEP_IMPLEMENTED_PRICE_POLICIES.includes(version);
}

/** True for a job of a rule newer than the one every released image understands. */
export function hasNewerPricePolicy(version: number | null): version is number {
  return version !== null && version > DEEP_BASE_PRICE_POLICY;
}

/** Told to auth-service at a start: the newest rule this image runs, or nothing while it runs only the first. */
export function newestPricePolicy(): { pricePolicyVersion?: number } {
  const newest = Math.max(...DEEP_IMPLEMENTED_PRICE_POLICIES);
  return newest > DEEP_BASE_PRICE_POLICY ? { pricePolicyVersion: newest } : {};
}

/**
 * The same test in SQL. Put it inside an `AND` list: several job filters carry an `OR` of their own, and a second
 * `OR` key would replace the first. Never write it as a `NOT`: SQL drops the rows with an empty version.
 */
export function knownPricePolicy(): Prisma.ResearchJobWhereInput {
  return {
    OR: [
      { pricePolicyVersion: null },
      { pricePolicyVersion: { in: [...DEEP_IMPLEMENTED_PRICE_POLICIES] } },
    ],
  };
}

/** Jobs only a newer image can settle, and that still owe their settlement. */
export function unsettledUnknownPolicy(): Prisma.ResearchJobWhereInput {
  return {
    settledAt: null,
    pricePolicyVersion: { not: null, notIn: [...DEEP_IMPLEMENTED_PRICE_POLICIES] },
  };
}
