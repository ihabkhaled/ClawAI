import type {
  DeepResearchJobSize,
  FeatureAccessMap,
  ModelCostClass,
  Permission,
  PlanModelAccessMode,
  QuotaWindow,
} from '@claw/shared-types';

export type PlanFeatureGates = {
  allowCompareMode: boolean;
  allowJudgeMode: boolean;
  allowResearchMode: boolean;
  // First-class sibling of allowJudgeMode. Unlocks the second-pass Critic LLM
  // in compare-mode runs. UI keeps criticEnabled gated behind judgeEnabled,
  // backend asserts BOTH allowJudgeMode + allowCriticReview when criticEnabled
  // is true so the flag works the same way every other plan feature does.
  allowCriticReview: boolean;
  allowWorkspaces: boolean;
  allowMemory: boolean;
  allowContextPacks: boolean;
  // Per-lab plan-tier gates for the 9 advanced orchestration pages. Each is
  // paired with a matching Permission (e.g. CONSENSUS_MODE_USE) — a page
  // requires BOTH the permission and the feature gate.
  allowConsensusMode: boolean;
  allowEscalationChain: boolean;
  allowRepairLab: boolean;
  allowTaskDecomposer: boolean;
  allowBestOfN: boolean;
  allowVerifier: boolean;
  allowPipelineLab: boolean;
  allowCostEnsemble: boolean;
  allowRolePack: boolean;
  // Media gates (ADR-122). Free keeps the basics — image understanding, voice
  // notes, short video — and these are the paid half. Each is enforced by the
  // service that EXECUTES the media work, never by the browser.
  // Image generation and image edit (image-service, every entry path).
  allowImageGeneration: boolean;
  // A second, paid model describing an image the chat model cannot see
  // (chat-service VisionHelperManager). Without it: OCR + the honest note.
  allowHelperVision: boolean;
  // Spoken replies. Enforced by the text-to-speech endpoint.
  allowTextToSpeech: boolean;
  // Plugins and MCP. ON for every plan including Free (a missing value from an
  // older auth-service reads as off, failing closed). Install and own-server
  // caps are in limits.maxInstalledPlugins / limits.maxUserMcpServers.
  allowPlugins: boolean;
};

export type AllowedModel = {
  provider: string;
  model: string;
  isAllowed: boolean;
  allowAsPrimary: boolean;
  allowAsFallback: boolean;
  allowAsJudge: boolean;
  allowInCompare: boolean;
  dailyTokenLimitOverride: number | null;
};

// Mirror of the auth-service UserEntitlements contract returned by
// GET /internal/users/:id/entitlements.
export type UserEntitlements = {
  userId: string;
  role: string;
  isAdmin: boolean;
  permissions: Permission[];
  plan: {
    id: string;
    slug: string;
    name: string;
    isTrial: boolean;
    // The plan new accounts get. Absent = an older auth-service.
    isDefault?: boolean;
    trialEndsAt: string | null;
    isTrialExpired: boolean;
    limits: {
      dailyTokens: number | null;
      weeklyTokens: number | null;
      monthlyTokens: number | null;
      chatsPerDay: number | null;
      messagesPerDay: number | null;
      // Longest prompt of one call the platform pays for. `null` = no cap; absent = an older auth-service.
      maxInputTokensPerCall?: number | null;
      workspaceConnections: number | null;
      contextPacks: number | null;
      memoryItems: number | null;
      // Longest video the plan processes, in seconds. `null` = unlimited,
      // `0` = video disabled. Read it through `resolvePlanLimit`, never `?? 0`.
      maxVideoSeconds: number | null;
      // Plugin installs and own MCP servers. `null` = unlimited, `0` = disabled.
      maxInstalledPlugins: number | null;
      maxUserMcpServers: number | null;
      // Plugin tool calls per UTC day (metered as PLUGIN_CALLS by auth-service). `null` =
      // unlimited, `0` = disabled. Read it through `resolvePlanLimit`, never `?? 0`.
      maxPluginCallsPerDay: number | null;
      // The Thread allowance, per UTC month and for the life of the account. `null` = no cap,
      // `0` = none. Enforced by auth-service at the Thread budget. Optional: an older
      // auth-service omits them.
      maxThreadGenerationsPerMonth?: number | null;
      maxThreadGenerationsLifetime?: number | null;
      // Deep research jobs per UTC month and how much work one may do. `null` = no cap, `0` = none.
      // Enforced by auth-service when a job asks to start. Optional: an older auth-service omits them.
      deepResearchJobsPerMonth?: number | null;
      deepResearchJobSize?: DeepResearchJobSize;
      // The most one included Deep research job may spend, micro-USD; null = none set. Optional like the rest.
      deepResearchMaxCostMicroUsdPerJob?: number | null;
    };
    featureGates: PlanFeatureGates;
  } | null;
  // The plan's state per product feature. Never read it alone: pass it through
  // `resolveEntitlementFeatureAccess`, which also checks the role and the platform
  // switch. A missing map or entry is HIDDEN (deny).
  featureAccess?: Partial<FeatureAccessMap>;
  // Optional during rolling upgrades; explicit modes disambiguate unrestricted
  // access from an empty allow-list or deny-all policy.
  // The user's choice when a turn would spend, or has used up, their credit (ADR-161, amended
  // 2026-12-12). Absent reads as 'FALLBACK' (today's behaviour, shown as Auto-free): answer from an
  // included model with a notice. 'ASK' does the same swap and tells the user, with a link to the
  // setting. 'STOP' ends the turn with the credit refusal instead. Optional so a rolling deploy
  // never changes behaviour.
  creditFallbackMode?: 'ASK' | 'FALLBACK' | 'STOP';
  // What the wallet holds, as two integers (micro-USD), for the AUTO credit guard only: the plan
  // allowance bucket still available (net of open holds) and the purchased credit. null = no PAYG
  // wallet (administrator, metering off) or unreadable. Optional and absent = no guard, so a
  // rolling deploy never changes behaviour. turnCeilingMicroUsd is the per-turn ceiling the guard
  // compares the allowance bucket with (auth setting auth.freeTurnCeilingMicroUsd, ADR-296); absent or
  // not a positive safe integer = no guard.
  paygWallet?: {
    grantAvailableMicroUsd: number;
    purchasedMicroUsd: number;
    turnCeilingMicroUsd?: number;
  } | null;
  modelAccessMode?: PlanModelAccessMode;
  allowedCostClasses?: ModelCostClass[];
  // `PROVIDER/bare-model` keys the plan credit plus bought credit cannot afford (ADR-350), and the models an
  // administrator switched off on the plan. Absent or empty = none hidden; `ALL_MODELS_HIDDEN_KEY` = every model, because auth could not read the prices.
  hiddenModels?: string[];
  // Keys of models outside `allowedCostClasses` that the user's unspent bought credit pays for (ADR-350). Read only
  // under ALLOW_COST_CLASSES. Absent or empty = none.
  creditUnlockedModels?: string[];
  // Optional during rolling deploys. ALLOW_COST_CLASSES fails closed when absent.
  // True when PAYG metering is on and the wallet has spendable credit (ADR-139).
  // Optional: an older auth-service omits it, which reads as false (fail closed).
  hasPaygCredit?: boolean;
  // The dearest model the plan's free credit-connector requests cover (output price, micro-USD
  // per million tokens). AUTO routing avoids anything dearer. Optional and null = no limit.
  freeCreditMaxModelOutputMicroUsd?: number | null;
  allowedModels: AllowedModel[];
  allowedProviders: string[];
  quota: {
    dailyLimit: number;
    used: number;
    remaining: number;
    unlimited: boolean;
    adminBypass: boolean;
    // Every enforced window, not just the day. Optional because an older
    // auth-service build omits it; consumers must treat absent as day-only
    // rather than as "no limits".
    windows?: QuotaWindowUsage[];
    // This month's real provider cost reached the plan's ceiling, a second
    // limit beside the token windows (REQ-QUOTA-001). Only the yes/no: the
    // ceiling and the spent amount are never sent. Optional because an older
    // auth-service omits it, and it is absent for an administrator.
    providerCostReached?: boolean;
    /** The user's bought credit pays past the token windows. Absent: a window that is short refuses. */
    boughtCreditContinues?: boolean;
  };
};

// One enforced token window. `limit: null` means unlimited for that window;
// `0` means disabled. They are not interchangeable.
export type QuotaWindowUsage = {
  window: QuotaWindow;
  limit: number | null;
  used: number;
};

// The role a model is being used in — gates against the per-mode flags.
export enum ModelUsageType {
  PRIMARY = 'PRIMARY',
  FALLBACK = 'FALLBACK',
  JUDGE = 'JUDGE',
  COMPARE = 'COMPARE',
}

/** `honourBoughtCredit`: the user's wallet hold pays for this call, so bought credit may open the model. */
export type BoughtCreditOptions = {
  honourBoughtCredit?: boolean;
};

export type PlanFeature = keyof PlanFeatureGates;
