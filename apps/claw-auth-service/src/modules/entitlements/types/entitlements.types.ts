import { type QuotaWindowUsage } from '../../quota/types/quota.types';
import {
  type DeepResearchJobSize,
  type FeatureAccessMap,
  type ModelCostClass,
  type Permission,
} from '@claw/shared-types';
import { type CreditFallbackMode, type PlanModelAccessMode } from '../../../generated/prisma';
import { type PlanFeatureGates, type PlanModelAccessView } from '../../plans/types/plans.types';

// The aggregate a downstream service needs to enforce a user's access. Returned
// by GET /internal/users/:id/entitlements and cached by the shared adapter.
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
    isDefault?: boolean;
    trialEndsAt: string | null;
    isTrialExpired: boolean;
    limits: {
      dailyTokens: number | null;
      weeklyTokens: number | null;
      monthlyTokens: number | null;
      chatsPerDay: number | null;
      messagesPerDay: number | null;
      // Longest prompt of one call the platform pays for; `null` = no cap.
      maxInputTokensPerCall: number | null;
      workspaceConnections: number | null;
      contextPacks: number | null;
      memoryItems: number | null;
      // Seconds. null = unlimited, 0 = video disabled (ADR-122).
      maxVideoSeconds: number | null;
      // Plugins: installs and own MCP servers. null = unlimited, 0 = disabled.
      maxInstalledPlugins: number | null;
      maxUserMcpServers: number | null;
      maxPluginCallsPerDay: number | null;
      // The Thread allowance: per UTC month and for the life of the account. null = no cap, 0 = none.
      maxThreadGenerationsPerMonth: number | null;
      maxThreadGenerationsLifetime: number | null;
      // Deep research jobs per UTC month (null = no cap, 0 = none) and the size of one job.
      deepResearchJobsPerMonth: number | null;
      deepResearchJobSize: DeepResearchJobSize;
    };
    featureGates: PlanFeatureGates;
  } | null;
  // The PLAN's state per product feature (ADR-242). Never read it alone: the rule also needs the
  // role and the service's platform switch (resolveFeatureAccess). No plan = HIDDEN.
  featureAccess: FeatureAccessMap;
  // The explicit mode disambiguates unrestricted access from an empty
  // allow-list or deny-all policy.
  modelAccessMode: PlanModelAccessMode;
  allowedCostClasses: ModelCostClass[];
  // `PROVIDER/bare-model` keys the plan's model credit plus unspent bought credit cannot afford (ADR-350; none while
  // that rule is off, `ALL_MODELS_HIDDEN_KEY` when the prices could not be read), and the models switched off on the plan.
  hiddenModels: string[];
  // Models outside `allowedCostClasses` that unspent bought credit pays for (ADR-350). Empty while the rule is off.
  creditUnlockedModels: string[];
  // PAYG metering is on and the wallet has spendable credit (ADR-139). Lets a
  // plan-locked media feature through; the PAYG reservation still gates spend.
  hasPaygCredit: boolean;
  // What a turn does when it would spend, or has used up, the credit (ADR-161): FALLBACK/ASK answer from an included model, STOP refuses.
  creditFallbackMode: CreditFallbackMode;
  // The plan allowance bucket (net of open holds) and the purchased credit, for chat-service's
  // AUTO credit guard (ADR-161 amendment 2026-12-12). null for an administrator, with metering
  // off, or when the wallet cannot be read.
  paygWallet: PaygWalletFigures | null;
  // The dearest model the plan's free credit-connector requests cover: its OUTPUT price in
  // micro-USD per million tokens. AUTO routing avoids anything dearer. null = no limit, and always
  // null for an administrator (ADR-162).
  freeCreditMaxModelOutputMicroUsd: number | null;
  allowedModels: PlanModelAccessView[];
  allowedProviders: string[];
  quota: {
    dailyLimit: number;
    used: number;
    remaining: number;
    // Day, week and month. Enforcement reads this; `remaining` is DAY only.
    windows: QuotaWindowUsage[];
    // ADMIN bypasses quota entirely.
    unlimited: boolean;
    adminBypass: boolean;
    // This month's real provider cost reached the plan's ceiling (REQ-QUOTA-001). The ceiling and the spent
    // amount are margin figures and never travel. Absent for an administrator.
    providerCostReached?: boolean;
    // The user's bought credit pays past the token windows. Absent means a window that is short refuses.
    boughtCreditContinues?: boolean;
  };
};

/** The signed-in user's own view: the entitlements and the monthly credit in force (never the money limit). */
export type MyEntitlements = UserEntitlements & {
  planTerms: { priceVersion: number; monthlyCreditMicroUsd: string } | null;
};

// What chat-service's AUTO credit guard reads, in integer micro-USD: the two wallet figures and the
// per-turn ceiling it compares the allowance bucket with (the auth setting
// `auth.freeTurnCeilingMicroUsd`, ADR-296). Mirrors `paygWallet` in `@claw/shared-entitlements`;
// `payg-wallet-contract.spec.ts` fails if the two drift.
export type PaygWalletFigures = {
  grantAvailableMicroUsd: number;
  purchasedMicroUsd: number;
  turnCeilingMicroUsd: number;
};

// What one wallet read yields for the entitlements payload.
export type PaygWalletFacts = {
  hasPaygCredit: boolean;
  paygWallet: PaygWalletFigures | null;
};

// The three wallet buckets (integer micro-USD) the entitlements payload is built from.
export type WalletBuckets = {
  grantMicroUsd: bigint;
  purchasedMicroUsd: bigint;
  reservedMicroUsd: bigint;
};
