import { type DeepResearchJobSize, type FeatureAccessMap } from '@claw/shared-types';
import { type Plan } from '../../../generated/prisma';

export type PlanFeatureAccessColumns = Partial<
  Pick<Plan, 'liveVideosAccess' | 'highlightsAccess' | 'threadGenerationAccess'>
>;

export type PlanFeatureAccessSnapshot = {
  featureAccess: FeatureAccessMap;
  maxThreadGenerationsPerMonth: number | null;
  maxThreadGenerationsLifetime: number | null;
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: DeepResearchJobSize;
  deepResearchOveragePriceMicroUsd: number | null;
  deepResearchMaxCostMicroUsdPerJob: number | null;
  deepResearchStartAllowed: boolean | null;
  deepResearchRetentionDays: number | null;
};
