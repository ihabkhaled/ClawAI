import { type ResearchJob, ResearchJobSize } from '../../../generated/prisma';
import { DEEP_JOB_HARD_LINKS, DEEP_JOB_HARD_PAGES } from '../constants/deep-discovery.constants';
import type { DeepDiscoveryTunables, DeepJobBounds } from '../types/deep-discovery.types';

type SizedJob = Pick<ResearchJob, 'size' | 'maxPages' | 'maxCostMicroUsd'>;

/**
 * What one job may read, keep and spend: its size's registry numbers, never past the hard code ceilings. The plan's
 * own page cap can raise the page bound but never lower it below the size; its money cap can only lower the money
 * bound. A job's size is a plan setting, so this is the one place that turns it into numbers.
 */
export function deepJobBoundsOf(job: SizedJob, tunables: DeepDiscoveryTunables): DeepJobBounds {
  const large = job.size === ResearchJobSize.LARGE;
  const sizePages = large ? tunables.largeMaxPages : tunables.standardMaxPages;
  const sizeMoney = large ? tunables.largeMaxCostMicroUsd : tunables.standardMaxCostMicroUsd;
  const ownMoney = job.maxCostMicroUsd === null ? null : Number(job.maxCostMicroUsd);
  return {
    maxPages: Math.min(DEEP_JOB_HARD_PAGES, Math.max(sizePages, job.maxPages)),
    maxLinks: Math.min(DEEP_JOB_HARD_LINKS, tunables.maxLinksPerJob),
    maxCostMicroUsd: ownMoney === null ? sizeMoney : Math.min(sizeMoney, ownMoney),
  };
}

/** The bounds a job has when no registry reading is at hand: its own columns (a caller that predates sizes). */
export function ownBoundsOf(job: SizedJob): DeepJobBounds {
  return {
    maxPages: job.maxPages,
    maxLinks: DEEP_JOB_HARD_LINKS,
    maxCostMicroUsd: job.maxCostMicroUsd === null ? null : Number(job.maxCostMicroUsd),
  };
}
