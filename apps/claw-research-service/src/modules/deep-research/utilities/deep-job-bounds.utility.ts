import { type ResearchJob, ResearchJobSize } from '../../../generated/prisma';
import { DEEP_JOB_HARD_LINKS, DEEP_JOB_HARD_PAGES } from '../constants/deep-discovery.constants';
import type { DeepDiscoveryTunables, DeepJobBounds } from '../types/deep-discovery.types';

type SizedJob = Pick<
  ResearchJob,
  'size' | 'maxQueries' | 'maxPages' | 'maxMinutes' | 'maxCostMicroUsd'
>;

/**
 * What one job may search, read, run and spend: the LOWEST of the numbers saved on the job when it started (they
 * already carry the platform row, the plan row and the request) and its size's registry numbers now, never past
 * the hard code ceilings (money excepted, see below). So an admin who lowers a size number stops running jobs at their
 * next slice, and a
 * job never reads more than the cap its own view shows. A job's size is a plan setting, so this is the one place
 * that turns it into numbers.
 */
export function deepJobBoundsOf(job: SizedJob, tunables: DeepDiscoveryTunables): DeepJobBounds {
  const large = job.size === ResearchJobSize.LARGE;
  const sizeMoney = large ? tunables.largeMaxCostMicroUsd : tunables.standardMaxCostMicroUsd;
  const ownMoney = job.maxCostMicroUsd === null ? null : Number(job.maxCostMicroUsd);
  return {
    maxQueries: Math.min(
      job.maxQueries,
      large ? tunables.largeMaxQueries : tunables.standardMaxQueries,
    ),
    maxMinutes: Math.min(
      job.maxMinutes,
      large ? tunables.largeMaxMinutes : tunables.standardMaxMinutes,
    ),
    maxPages: Math.min(
      DEEP_JOB_HARD_PAGES,
      job.maxPages,
      large ? tunables.largeMaxPages : tunables.standardMaxPages,
    ),
    maxLinks: Math.min(DEEP_JOB_HARD_LINKS, tunables.maxLinksPerJob),
    maxDrySiteQueries: tunables.maxQueriesWithoutNewSite,
    // The money cap saved on the job already is what the person may spend: their plan's per-job cap or, for a
    // bought budget, the budget less the margin (ADR-311). The size number is only the fallback for a job with none.
    maxCostMicroUsd: ownMoney ?? sizeMoney,
  };
}

/** The bounds a job has when no registry reading is at hand: its own columns (a caller that predates sizes). */
export function ownBoundsOf(job: SizedJob): DeepJobBounds {
  return {
    maxQueries: job.maxQueries,
    maxMinutes: job.maxMinutes,
    maxPages: job.maxPages,
    maxLinks: DEEP_JOB_HARD_LINKS,
    maxCostMicroUsd: job.maxCostMicroUsd === null ? null : Number(job.maxCostMicroUsd),
  };
}
