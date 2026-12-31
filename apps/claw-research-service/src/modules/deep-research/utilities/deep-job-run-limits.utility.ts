import type { CachedSettingsReader } from '@claw/shared-settings';

import { deepJobSettings } from '../../tunable-settings/settings/deep-job.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import type { DeepJobRunLimits } from '../types/deep-research.types';

const MS_PER_HOUR = 3_600_000;

/** How a job paces, retries and gives up, as the registry holds it (`research.deepJob.*`); a missing reader serves the defaults. */
export function readDeepJobRunLimits(reader?: CachedSettingsReader): DeepJobRunLimits {
  const read = (definition: (typeof deepJobSettings)[keyof typeof deepJobSettings]): number =>
    readResearchSetting(reader, definition);
  const failuresBeforeBackoff = read(deepJobSettings.failuresBeforeBackoff);
  return {
    failuresBeforeBackoff,
    // A job never gives up before it has started backing off, whatever was stored.
    maxConsecutiveFailures: Math.max(
      failuresBeforeBackoff,
      read(deepJobSettings.maxConsecutiveFailures),
    ),
    maxResumes: read(deepJobSettings.maxResumes),
    maxDryQueries: read(deepJobSettings.maxDryQueries),
    planRetryMs: read(deepJobSettings.planRetryMs),
    pagesPhaseMs: read(deepJobSettings.pagesPhaseMs),
    termMinHosts: read(deepJobSettings.termMinHosts),
    sliceQueries: read(deepJobSettings.sliceQueries),
    derivedPerRefill: read(deepJobSettings.derivedPerRefill),
    sitePerRefill: read(deepJobSettings.sitePerRefill),
    jobTtlMs: read(deepJobSettings.jobTtlHours) * MS_PER_HOUR,
    jobListLimit: read(deepJobSettings.jobListLimit),
    sourcesShownLimit: read(deepJobSettings.sourcesShownLimit),
    budgetDecisionHours: read(deepJobSettings.budgetDecisionHours),
  };
}

/** What a hand-built caller (a test, a path with no reader) runs with: the seeded defaults. */
export const DEFAULT_DEEP_JOB_RUN_LIMITS: Readonly<DeepJobRunLimits> = readDeepJobRunLimits();
