import {
  DEEP_PLAN_BAD_VERDICTS,
  DEEP_PLAN_DOMAIN_LABEL_PATTERN,
  DEEP_PLAN_DOMAIN_MAX_CHARS,
  DEEP_PLAN_DOMAIN_SUFFIX_PATTERN,
  DEEP_PLAN_OWNERSHIP_ORDER,
} from '../constants/deep-planner.constants';
import { headOf, queryKeyOf, schedule } from './deep-job-query-planner.utility';
import type { ResearchCatalogSource } from '../../../generated/prisma';
import type { DeepJobPlanState } from '../types/deep-research.types';
import type {
  DeepPlanCatalogSite,
  DeepPlannerLimits,
  DeepPlanQuery,
} from '../types/deep-planner.types';

export type DeepCatalogRow = Pick<
  ResearchCatalogSource,
  | 'domain'
  | 'countries'
  | 'ownershipLabel'
  | 'feedUrl'
  | 'lastVerdict'
  | 'successCount'
  | 'failureCount'
>;

const ownershipRank = (label: string): number => {
  const rank = DEEP_PLAN_OWNERSHIP_ORDER.indexOf(label);
  return rank === -1 ? DEEP_PLAN_OWNERSHIP_ORDER.length : rank;
};

/**
 * The catalogue outlets a job may search for its involved countries: independent outlets first, then mainstream,
 * unknown and state-run; a row whose last probe was blocked or dead is skipped; within a group the outlet with the
 * better reading history comes first. At most `catalogQueriesPerCountry` per country and `catalogQueriesMax` in all.
 */
export function catalogSitesOf(
  rows: readonly DeepCatalogRow[],
  countries: readonly string[],
  limits: Pick<DeepPlannerLimits, 'catalogQueriesPerCountry' | 'catalogQueriesMax'>,
): DeepPlanCatalogSite[] {
  const chosen: DeepPlanCatalogSite[] = [];
  const seen = new Set<string>();
  for (const country of countries) {
    const ranked = rows
      .filter(
        (row) =>
          row.countries.includes(country) &&
          isDomain(row.domain) &&
          (row.lastVerdict === null || !DEEP_PLAN_BAD_VERDICTS.has(row.lastVerdict)),
      )
      .sort(
        (a, b) =>
          ownershipRank(a.ownershipLabel) - ownershipRank(b.ownershipLabel) ||
          b.successCount - b.failureCount - (a.successCount - a.failureCount) ||
          a.domain.localeCompare(b.domain),
      );
    let taken = 0;
    for (const row of ranked) {
      if (taken >= limits.catalogQueriesPerCountry || chosen.length >= limits.catalogQueriesMax) {
        break;
      }
      if (!seen.has(row.domain)) {
        seen.add(row.domain);
        taken += 1;
        chosen.push({
          domain: row.domain,
          country,
          feedUrl: row.feedUrl,
          ownershipLabel: row.ownershipLabel,
        });
      }
    }
  }
  return chosen;
}

/** The site searches for those outlets. `site:` is added here, by code: it is the only operator a job sends. */
export function catalogQueriesOf(
  sites: readonly DeepPlanCatalogSite[],
  topic: string,
  language: string | null,
): DeepPlanQuery[] {
  const head = headOf(topic);
  return head === ''
    ? []
    : sites.map((site) => ({
        query: `site:${site.domain} ${head}`,
        language,
        country: site.country,
        sourceType: null,
        subQuestion: null,
        origin: 'CATALOG' as const,
      }));
}

/**
 * How many of the plan's queries go to the search queue now. The last ones are held back for the gap rounds (at most
 * a third of the list, and no more than the gap rounds could add), so a gap round has something fresh to search.
 */
export function scheduledCountOf(
  total: number,
  limits: Pick<DeepPlannerLimits, 'gapMaxRounds' | 'gapQueriesPerRound'>,
): number {
  const reserve = Math.min(Math.floor(total / 3), limits.gapMaxRounds * limits.gapQueriesPerRound);
  return total - reserve;
}

/** The queue after adding queries: each once, in order, never one that was already asked. */
export function withPlanQueries(
  state: DeepJobPlanState,
  queries: readonly DeepPlanQuery[],
): DeepJobPlanState {
  return schedule(
    state,
    queries.map((entry) => entry.query),
  );
}

/** Queries of the plan not yet scheduled for this state, newest plan order, for a gap round. */
export function unusedPlanQueries(
  state: DeepJobPlanState,
  queries: readonly DeepPlanQuery[],
): DeepPlanQuery[] {
  const used = new Set(state.used);
  return queries.filter((entry) => !used.has(queryKeyOf(entry.query)));
}

/** A plain host name: dot-separated labels and a letters-only ending. No scheme, port, path or space. */
function isDomain(domain: string): boolean {
  const labels = domain.split('.');
  const suffix = labels.at(-1) ?? '';
  return (
    domain.length <= DEEP_PLAN_DOMAIN_MAX_CHARS &&
    labels.length >= 2 &&
    DEEP_PLAN_DOMAIN_SUFFIX_PATTERN.test(suffix) &&
    labels.slice(0, -1).every((label) => DEEP_PLAN_DOMAIN_LABEL_PATTERN.test(label))
  );
}
