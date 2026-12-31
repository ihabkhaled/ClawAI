import {
  type DeepResearchJobSize,
  type FeatureAccessMap,
  type FeatureAccessState,
} from '@claw/shared-types';
import { type Plan, type PlanFeatureAccessState } from '../../../generated/prisma';
import {
  type PlanFeatureAccessColumns,
  type PlanFeatureAccessSnapshot,
} from '../types/plan-feature-access.types';

/** The plan's three columns as the contract's map. */
export function toFeatureAccessMap(
  plan: Pick<Plan, 'liveVideosAccess' | 'highlightsAccess' | 'threadGenerationAccess'>,
): FeatureAccessMap {
  return {
    LIVE_VIDEOS: plan.liveVideosAccess as FeatureAccessState,
    HIGHLIGHTS: plan.highlightsAccess as FeatureAccessState,
    THREAD_GENERATION: plan.threadGenerationAccess as FeatureAccessState,
  };
}

function toColumns(states: Partial<FeatureAccessMap>): PlanFeatureAccessColumns {
  const columns: PlanFeatureAccessColumns = {};
  if (states.LIVE_VIDEOS !== undefined) {
    columns.liveVideosAccess = states.LIVE_VIDEOS as PlanFeatureAccessState;
  }
  if (states.HIGHLIGHTS !== undefined) {
    columns.highlightsAccess = states.HIGHLIGHTS as PlanFeatureAccessState;
  }
  if (states.THREAD_GENERATION !== undefined) {
    columns.threadGenerationAccess = states.THREAD_GENERATION as PlanFeatureAccessState;
  }
  return columns;
}

/** A plan DTO as the row it writes: the `featureAccess` map becomes its columns. */
export function toPlanWriteData<T extends { featureAccess?: Partial<FeatureAccessMap> }>(
  dto: T,
): Omit<T, 'featureAccess'> & PlanFeatureAccessColumns {
  const { featureAccess, ...rest } = dto;
  return { ...rest, ...toColumns(featureAccess ?? {}) };
}

/** The two plan-view fields that come from the feature columns. */
export function toPlanFeatureFields(
  plan: Pick<
    Plan,
    | 'liveVideosAccess'
    | 'highlightsAccess'
    | 'threadGenerationAccess'
    | 'maxThreadGenerationsPerMonth'
    | 'maxThreadGenerationsLifetime'
    | 'deepResearchJobsPerMonth'
    | 'deepResearchJobSize'
    | 'deepResearchOveragePriceMicroUsd'
    | 'deepResearchMaxCostMicroUsdPerJob'
    | 'deepResearchStartAllowed'
    | 'deepResearchRetentionDays'
  >,
): PlanFeatureAccessSnapshot {
  return {
    featureAccess: toFeatureAccessMap(plan),
    maxThreadGenerationsPerMonth: plan.maxThreadGenerationsPerMonth,
    maxThreadGenerationsLifetime: plan.maxThreadGenerationsLifetime,
    deepResearchJobsPerMonth: plan.deepResearchJobsPerMonth,
    deepResearchJobSize: plan.deepResearchJobSize as DeepResearchJobSize,
    deepResearchOveragePriceMicroUsd: plan.deepResearchOveragePriceMicroUsd,
    deepResearchMaxCostMicroUsdPerJob: plan.deepResearchMaxCostMicroUsdPerJob,
    deepResearchStartAllowed: plan.deepResearchStartAllowed,
    deepResearchRetentionDays: plan.deepResearchRetentionDays,
  };
}

/** What the audit line compares and records. */
export function toFeatureAccessSnapshot(
  plan: PlanFeatureAccessSnapshot,
): PlanFeatureAccessSnapshot {
  return {
    featureAccess: plan.featureAccess,
    maxThreadGenerationsPerMonth: plan.maxThreadGenerationsPerMonth,
    maxThreadGenerationsLifetime: plan.maxThreadGenerationsLifetime,
    deepResearchJobsPerMonth: plan.deepResearchJobsPerMonth,
    deepResearchJobSize: plan.deepResearchJobSize,
    deepResearchOveragePriceMicroUsd: plan.deepResearchOveragePriceMicroUsd,
    deepResearchMaxCostMicroUsdPerJob: plan.deepResearchMaxCostMicroUsdPerJob,
    deepResearchStartAllowed: plan.deepResearchStartAllowed,
    deepResearchRetentionDays: plan.deepResearchRetentionDays,
  };
}
