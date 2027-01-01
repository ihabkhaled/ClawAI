import { and, or } from '@prisma/orm-postgres/orm-client';

import {
  DEEP_BASE_PRICE_POLICY,
  DEEP_IMPLEMENTED_PRICE_POLICIES,
} from '../constants/deep-price-policy.constants';
import type { ResearchJobCondition } from '../types/deep-job-condition.types';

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

/** The same test as a database filter. Never write it as a `not`: SQL drops the rows with an empty version. */
export function knownPricePolicy(): ResearchJobCondition {
  return (job) =>
    or(
      job.pricePolicyVersion.isNull(),
      job.pricePolicyVersion.in([...DEEP_IMPLEMENTED_PRICE_POLICIES]),
    );
}

/** Jobs only a newer image can settle, and that still owe their settlement. */
export function unsettledUnknownPolicy(): ResearchJobCondition {
  return (job) =>
    and(
      job.settledAt.isNull(),
      job.pricePolicyVersion.isNotNull(),
      job.pricePolicyVersion.notIn([...DEEP_IMPLEMENTED_PRICE_POLICIES]),
    );
}
