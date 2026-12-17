import { ResearchProbeVerdict, ResearchReadRoute } from '../../../generated/prisma';
import { CatalogFetchFailure } from '../enums/catalog-fetch-failure.enum';
import type { CatalogReadAttempt, CatalogReadResult } from '../types/catalog.types';

const ROUTE_VERDICT: ReadonlyMap<ResearchReadRoute, ResearchProbeVerdict> = new Map([
  [ResearchReadRoute.LIVE, ResearchProbeVerdict.READ_LIVE],
  [ResearchReadRoute.FEED, ResearchProbeVerdict.READ_FEED],
  [ResearchReadRoute.API, ResearchProbeVerdict.READ_API],
]);

/** True for a verdict that means a lawful route returned real links or text. */
export function isReadVerdict(verdict: ResearchProbeVerdict): boolean {
  return (
    verdict === ResearchProbeVerdict.READ_LIVE ||
    verdict === ResearchProbeVerdict.READ_FEED ||
    verdict === ResearchProbeVerdict.READ_API ||
    verdict === ResearchProbeVerdict.READ_VENDOR
  );
}

/**
 * The verdict of one read of the site through the product's own fetch path: a protocol that returned links is a read
 * (by its route); a home page that came back with no machine-readable list is METADATA_ONLY; a home page refused by
 * robots.txt or policy is BLOCKED; nothing readable at all is DEAD. A block is a valid, recorded result.
 */
export function verdictOfRead(
  result: CatalogReadResult | null,
  attempts: readonly CatalogReadAttempt[],
  failureOfHome: CatalogFetchFailure | undefined,
): ResearchProbeVerdict {
  if (result !== null) {
    return ROUTE_VERDICT.get(result.route) ?? ResearchProbeVerdict.READ_LIVE;
  }
  if (attempts.some((attempt) => attempt.ok)) {
    return ResearchProbeVerdict.METADATA_ONLY;
  }
  return failureOfHome === CatalogFetchFailure.REFUSED
    ? ResearchProbeVerdict.BLOCKED
    : ResearchProbeVerdict.DEAD;
}
