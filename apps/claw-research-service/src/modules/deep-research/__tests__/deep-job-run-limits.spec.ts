import { SettingFailMode, validateValue } from '@claw/shared-settings';
import { describe, expect, it } from 'vitest';

import { deepJobSettings } from '../../tunable-settings/settings/deep-job.settings';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import {
  DEFAULT_DEEP_JOB_RUN_LIMITS,
  readDeepJobRunLimits,
} from '../utilities/deep-job-run-limits.utility';
import { sliceQueryRoom, stopReasonBeforeSlice } from '../utilities/deep-job-limits.utility';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepJobSettings } from '../types/deep-research.types';

const definitions = Object.values(deepJobSettings);

describe('deep job run settings', () => {
  it('seeds exactly what deep-research.constants.ts held before the keys existed', () => {
    expect(DEFAULT_DEEP_JOB_RUN_LIMITS).toEqual({
      failuresBeforeBackoff: 3,
      maxConsecutiveFailures: 12,
      maxResumes: 5,
      maxDryQueries: 20,
      planRetryMs: 60_000,
      pagesPhaseMs: 30_000,
      termMinHosts: 2,
      sliceQueries: 5,
      derivedPerRefill: 8,
      sitePerRefill: 4,
      jobTtlMs: 24 * 60 * 60 * 1000,
      jobListLimit: 20,
      sourcesShownLimit: 600,
      budgetDecisionHours: 24,
    });
  });

  it('registers all 14 keys under research.deepJob. with a default inside its bounds and a default fail mode', () => {
    expect(definitions).toHaveLength(14);
    for (const definition of definitions) {
      expect(definition.key.startsWith('research.deepJob.')).toBe(true);
      expect(researchSettingsRegistry.definitions).toContain(definition);
      expect(definition.failMode).toBe(SettingFailMode.Default);
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  it('refuses a value outside the bounds instead of clamping it', () => {
    for (const definition of definitions) {
      expect(validateValue(definition, definition.max + 1).ok).toBe(false);
      expect(validateValue(definition, definition.min - 1).ok).toBe(false);
      expect(validateValue(definition, definition.default + 0.5).ok).toBe(false);
    }
  });

  it('serves the default when a stored value is out of range (it is never clamped)', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.deepJob.maxResumes', '9999'),
    ]);
    expect(readDeepJobRunLimits(reader).maxResumes).toBe(5);
  });

  it('applies a changed value and converts the lifetime from hours to milliseconds', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.deepJob.jobTtlHours', '48'),
      storedRow('research.deepJob.sliceQueries', '2'),
    ]);
    const limits = readDeepJobRunLimits(reader);
    expect(limits.jobTtlMs).toBe(48 * 3_600_000);
    expect(limits.sliceQueries).toBe(2);
  });

  it('never lets the give-up count sit below the back-off count', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.deepJob.failuresBeforeBackoff', '20'),
      storedRow('research.deepJob.maxConsecutiveFailures', '5'),
    ]);
    expect(readDeepJobRunLimits(reader).maxConsecutiveFailures).toBe(20);
  });

  it('serves the defaults when the reader throws', () => {
    const broken = {
      get: () => {
        throw new Error('table blinked');
      },
    } as never;
    expect(readDeepJobRunLimits(broken)).toEqual(DEFAULT_DEEP_JOB_RUN_LIMITS);
  });
});

const switchOn = { enabled: true, adminPreview: false } as unknown as DeepJobSettings;
const bounds = { maxQueries: 100, maxPages: 100, maxMinutes: 60, maxCostMicroUsd: null } as never;

function jobWith(overrides: Record<string, unknown>): ResearchJob {
  return {
    cancelRequested: false,
    startedByAdmin: false,
    resumeCount: 0,
    consecutiveFailures: 0,
    planState: { dryQueries: 0 },
    activeMs: 0,
    costMicroUsd: 0n,
    queriesUsed: 0,
    pagesUsed: 0,
    expiresAt: new Date(Date.now() + 3_600_000),
    ...overrides,
  } as unknown as ResearchJob;
}

describe('the limits change how a job stops', () => {
  it('stops after more restarts than the setting allows, and not before', () => {
    const job = jobWith({ resumeCount: 3 });
    expect(stopReasonBeforeSlice(job, switchOn, Date.now(), bounds)).toBeNull();
    const tight = { ...DEFAULT_DEEP_JOB_RUN_LIMITS, maxResumes: 2 };
    expect(stopReasonBeforeSlice(job, switchOn, Date.now(), bounds, tight)).toBe(
      DeepJobStopReason.TOO_MANY_RESTARTS,
    );
  });

  it('ends as providers unavailable at the configured number of failures in a row', () => {
    const job = jobWith({ consecutiveFailures: 4 });
    expect(stopReasonBeforeSlice(job, switchOn, Date.now(), bounds)).toBeNull();
    const tight = { ...DEFAULT_DEEP_JOB_RUN_LIMITS, maxConsecutiveFailures: 4 };
    expect(stopReasonBeforeSlice(job, switchOn, Date.now(), bounds, tight)).toBe(
      DeepJobStopReason.PROVIDERS_UNAVAILABLE,
    );
  });

  it('ends as saturated at the configured number of dry searches', () => {
    const job = jobWith({ planState: { ...emptyPlanState(), dryQueries: 6 } });
    expect(stopReasonBeforeSlice(job, switchOn, Date.now(), bounds)).toBeNull();
    const tight = { ...DEFAULT_DEEP_JOB_RUN_LIMITS, maxDryQueries: 6 };
    expect(stopReasonBeforeSlice(job, switchOn, Date.now(), bounds, tight)).toBe(
      DeepJobStopReason.SATURATED,
    );
  });

  it('sends the configured number of searches in one slice', () => {
    const job = jobWith({});
    expect(sliceQueryRoom(job, 0, bounds)).toBe(5);
    expect(sliceQueryRoom(job, 0, bounds, { sliceQueries: 2 })).toBe(2);
  });
});

describe('the job lifetime, as it is today', () => {
  it('ends a job at its lifetime even when it has done no work, and not a millisecond before', () => {
    const job = jobWith({ activeMs: 0, expiresAt: new Date(1_000_000) });

    expect(stopReasonBeforeSlice(job, switchOn, 999_999, bounds)).toBeNull();
    expect(stopReasonBeforeSlice(job, switchOn, 1_000_000, bounds)).toBe(
      DeepJobStopReason.TIME_CAP,
    );
  });
});
