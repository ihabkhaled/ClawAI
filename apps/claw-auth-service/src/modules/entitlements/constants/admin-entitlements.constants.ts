import { DeepResearchJobSize, FeatureAccessState } from '@claw/shared-types';
import { type UserEntitlements } from '../types/entitlements.types';

/** Administrators are always allowed; each service's platform switch still applies. */
export const ADMIN_FEATURE_ACCESS: UserEntitlements['featureAccess'] = {
  LIVE_VIDEOS: FeatureAccessState.ENABLED,
  HIGHLIGHTS: FeatureAccessState.ENABLED,
  THREAD_GENERATION: FeatureAccessState.ENABLED,
};

/** An account with no plan includes no feature. */
export const NO_PLAN_FEATURE_ACCESS: UserEntitlements['featureAccess'] = {
  LIVE_VIDEOS: FeatureAccessState.HIDDEN,
  HIGHLIGHTS: FeatureAccessState.HIDDEN,
  THREAD_GENERATION: FeatureAccessState.HIDDEN,
};

export const ADMIN_ENTITLEMENT_PLAN: NonNullable<UserEntitlements['plan']> = {
  id: 'admin-unlimited',
  slug: 'admin',
  name: 'Admin',
  isTrial: false,
  trialEndsAt: null,
  isTrialExpired: false,
  limits: {
    dailyTokens: null,
    weeklyTokens: null,
    monthlyTokens: null,
    chatsPerDay: null,
    messagesPerDay: null,
    maxInputTokensPerCall: null,
    workspaceConnections: null,
    contextPacks: null,
    memoryItems: null,
    maxVideoSeconds: null,
    maxInstalledPlugins: null,
    maxUserMcpServers: null,
    maxPluginCallsPerDay: null,
    maxThreadGenerationsPerMonth: null,
    maxThreadGenerationsLifetime: null,
    deepResearchJobsPerMonth: null,
    deepResearchJobSize: DeepResearchJobSize.LARGE,
    deepResearchMaxCostMicroUsdPerJob: null,
  },
  featureGates: {
    allowCompareMode: true,
    allowJudgeMode: true,
    allowResearchMode: true,
    allowCriticReview: true,
    allowWorkspaces: true,
    allowMemory: true,
    allowContextPacks: true,
    allowConsensusMode: true,
    allowEscalationChain: true,
    allowRepairLab: true,
    allowTaskDecomposer: true,
    allowBestOfN: true,
    allowVerifier: true,
    allowPipelineLab: true,
    allowCostEnsemble: true,
    allowRolePack: true,
    allowImageGeneration: true,
    allowHelperVision: true,
    allowTextToSpeech: true,
    allowPlugins: true,
  },
};
