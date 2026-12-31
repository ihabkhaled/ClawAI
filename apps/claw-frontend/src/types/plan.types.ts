import type { DeepResearchJobSize, FeatureAccessMap, PaygWalletSnapshot } from '@claw/shared-types';

import type {
  PLAN_CLEARABLE_FIELDS,
  PLAN_FILE_CAP_DEFAULT,
  PLAN_FILE_CAP_FIELDS,
} from '@/constants/plan.constants';
import type { QuotaWindowKind } from '@/enums/quota-window-kind.enum';
import type { UseMyUsageByClientReturn } from '@/types/client-surface.types';
import type { PlanFeatureRow } from '@/types/feature-access.types';
import type { UseFeatureUsageResult } from '@/types/feature-usage.types';

import type { PlanLifecycleStatus } from '../enums/plan-lifecycle-status.enum';
import type { PlanModelAccessMode } from '../enums/plan-model-access-mode.enum';
import type { UserRole } from '../enums/user-role.enum';

import type { UseCreditPageReturn } from './credit-hook.types';
import type { TranslateFunction } from './i18n.types';
import type { TrialStatusBannerView } from './trial-status.types';

// ─── Backend DTO mirrors (claw-auth-service plans/roles/entitlements) ─────────

export type PlanModelAccessView = {
  provider: string;
  model: string;
  isAllowed: boolean;
  allowAsPrimary: boolean;
  allowAsFallback: boolean;
  allowAsJudge: boolean;
  allowInCompare: boolean;
  dailyTokenLimitOverride: number | null;
};

export type PlanView = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  priceMonthly: number | null;
  priceYearly: number | null;
  currency: string | null;
  displayOrder: number;
  /** The plan a new signup is granted. */
  isDefault: boolean;
  /** The plan the public pricing page badges "Most popular". */
  isPopular: boolean;
  isActive: boolean;
  isPublic: boolean;
  isTrial: boolean;
  trialDurationDays: number | null;
  lifecycleStatus: PlanLifecycleStatus;
  replacementPlanId: string | null;
  retiredAt: string | null;
  dailyTokenQuota: number;
  weeklyTokenQuota: number | null;
  monthlyTokenQuota: number | null;
  /**
   * A monthly FAIR-USE ceiling on total weighted provider spend, in integer
   * micro-USD — every provider, local models included.
   *
   * This is emphatically NOT the connector-credit allowance. It briefly was, and
   * the confusion is the whole reason this comment is long: a PAYG reservation
   * passes `null` for it, and the allowance is now derived from
   * {@link PlanView.paygCreditPercentBps} and the plan's price instead.
   *
   * `null` means no ceiling; `0` means every request is over budget. They are
   * not interchangeable.
   */
  monthlyProviderCostCeilingMicroUsd: number | null;
  /**
   * The share of the plan's monthly price that becomes connector credit, in
   * basis points. 3000 is 30%; the database bounds the column to 0..10000.
   *
   * The monthly grant is `activeMonthlyPrice.amountMinor × bps / 10000`, in
   * micro-USD. Pay $20 on a 30% plan and the wallet is granted $6.00. A plan
   * priced at $0 grants $0 — intended, not a bug.
   */
  paygCreditPercentBps: number;
  /**
   * Share of the monthly price that is the monthly money limit, in basis points; `null` = the fixed
   * ceiling above applies. Absent from an auth service that does not have it yet, and then the form
   * neither shows nor sends it.
   */
  costLimitPercentBps?: number | null;
  maxChatsPerDay: number | null;
  maxMessagesPerDay: number | null;
  maxWorkspaceConnections: number | null;
  maxContextPacks: number | null;
  maxMemoryItems: number | null;
  /** Longest video processed, in seconds. null = unlimited, 0 = disabled (ADR-122). */
  maxVideoSeconds: number | null;
  /** Plugin installs and own MCP servers. null = unlimited, 0 = disabled. */
  maxInstalledPlugins: number | null;
  maxUserMcpServers: number | null;
  /** Metered plugin calls per day. null = unlimited, 0 = disabled. Absent from an older auth-service. */
  maxPluginCallsPerDay?: number | null;
  /** Files per UTC day. null = unlimited, 0 = off, absent = the platform default applies. */
  maxFileGenerationsPerDay?: number | null;
  maxFileTransformsPerDay?: number | null;
  /** The plan's state per product feature (ADR-242). Absent from an older auth-service. */
  featureAccess?: FeatureAccessMap;
  /** Thread creations per UTC month and for the account's life. null = no cap, 0 = none. */
  maxThreadGenerationsPerMonth?: number | null;
  maxThreadGenerationsLifetime?: number | null;
  /** Deep research jobs per UTC month (null = no cap, 0 = none) and the size of one job. Absent from an older auth-service. */
  deepResearchJobsPerMonth?: number | null;
  /** What one included job may spend (micro-USD), from the plan; absent from an older server. */
  deepResearchMaxCostMicroUsdPerJob?: number | null;
  deepResearchStartAllowed?: boolean | null;
  deepResearchRetentionDays?: number | null;
  deepResearchJobSize?: DeepResearchJobSize;
  /** Price of one job above the monthly count, micro-USD; null/absent = the global price. */
  deepResearchOveragePriceMicroUsd?: number | null;
  /** Free requests per month per credit connector. null = unlimited, 0 = off. Absent from an older auth-service. */
  creditConnectorFreeRequestsPerMonth?: number | null;
  /** The free allowance's monthly money meter, micro-USD. null = no meter. Absent from an older auth-service. */
  creditConnectorFreeBudgetMicroUsd?: number | null;
  /** The dearest model the free allowance covers: output price, micro-USD per million tokens. null = no limit. */
  creditConnectorFreeMaxModelOutputMicroUsd?: number | null;
  /** Most prompt tokens one platform-paid call may carry. null = no cap, 0 = refuse. Absent from an older auth-service. */
  maxInputTokensPerCall?: number | null;
  maxOutputTokensPerCall?: number | null;
  /** Most one platform-paid call may cost, micro-USD. null = no cap, 0 = refuse. */
  maxCostPerCallMicroUsd?: number | null;
  allowCompareMode: boolean;
  allowJudgeMode: boolean;
  allowResearchMode: boolean;
  allowCriticReview: boolean;
  allowWorkspaces: boolean;
  allowMemory: boolean;
  allowContextPacks: boolean;
  allowConsensusMode: boolean;
  allowEscalationChain: boolean;
  allowRepairLab: boolean;
  allowTaskDecomposer: boolean;
  allowBestOfN: boolean;
  allowVerifier: boolean;
  allowPipelineLab: boolean;
  allowCostEnsemble: boolean;
  allowRolePack: boolean;
  allowImageGeneration: boolean;
  allowHelperVision: boolean;
  allowTextToSpeech: boolean;
  allowPlugins: boolean;
  modelAccessMode?: PlanModelAccessMode;
  allowedCostClasses?: string[];
  modelAccess: PlanModelAccessView[];
  createdAt: string;
  updatedAt: string;
};

export type PlanRetirementResult = {
  sourcePlanId: string;
  replacementPlanId: string;
  migratedAssignments: number;
  billingPending: number;
  alreadyRetired: boolean;
};

export type PlanRetirementCandidate = {
  id: string;
  name: string;
};

export type PlanModelAccessInput = {
  provider: string;
  model: string;
  isAllowed?: boolean;
  allowAsPrimary?: boolean;
  allowAsFallback?: boolean;
  allowAsJudge?: boolean;
  allowInCompare?: boolean;
  dailyTokenLimitOverride?: number | null;
};

export type CreatePlanRequest = {
  featureAccess?: Partial<FeatureAccessMap>;
  maxThreadGenerationsPerMonth?: number | null;
  maxThreadGenerationsLifetime?: number | null;
  /** Deep research jobs per UTC month (null = no cap, 0 = none) and the size of one job. Absent from an older auth-service. */
  deepResearchJobsPerMonth?: number | null;
  /** What one included job may spend (micro-USD), from the plan; absent from an older server. */
  deepResearchMaxCostMicroUsdPerJob?: number | null;
  deepResearchStartAllowed?: boolean | null;
  deepResearchRetentionDays?: number | null;
  deepResearchJobSize?: DeepResearchJobSize;
  /** Price of one job above the monthly count, micro-USD; null/absent = the global price. */
  deepResearchOveragePriceMicroUsd?: number | null;
  name: string;
  slug: string;
  description?: string;
  displayOrder?: number;
  isPublic?: boolean;
  isTrial: boolean;
  trialDurationDays: number | null;
  dailyTokenQuota: number;
  weeklyTokenQuota?: number;
  monthlyTokenQuota?: number;
  /** Fair-use ceiling on one user's monthly provider cost, integer micro-USD. null = none; omitted = untouched. */
  monthlyProviderCostCeilingMicroUsd?: number | null;
  /** Basis points, 0..10000. Omitted leaves the plan's current conversion rate untouched. */
  paygCreditPercentBps?: number;
  costLimitPercentBps?: number | null;
  maxChatsPerDay?: number;
  maxMessagesPerDay?: number;
  maxWorkspaceConnections?: number;
  maxContextPacks?: number;
  maxMemoryItems?: number;
  /** null sets unlimited; omitted leaves the plan's value untouched. */
  maxVideoSeconds?: number | null;
  /** Plugin installs and own MCP servers. null = unlimited, 0 = disabled. */
  maxInstalledPlugins?: number | null;
  maxUserMcpServers?: number | null;
  maxPluginCallsPerDay?: number | null;
  /** null sets unlimited; omitted keeps the platform default or the plan's value. */
  maxFileGenerationsPerDay?: number | null;
  maxFileTransformsPerDay?: number | null;
  /** null sets unlimited; omitted leaves the plan's value untouched. */
  creditConnectorFreeRequestsPerMonth?: number | null;
  /** null clears the meter; omitted leaves it untouched. */
  creditConnectorFreeBudgetMicroUsd?: number | null;
  /** null clears the price limit; omitted leaves it untouched. */
  creditConnectorFreeMaxModelOutputMicroUsd?: number | null;
  /** null clears the cap; omitted leaves it untouched. */
  maxInputTokensPerCall?: number | null;
  maxOutputTokensPerCall?: number | null;
  maxCostPerCallMicroUsd?: number | null;
  allowCompareMode?: boolean;
  allowJudgeMode?: boolean;
  allowResearchMode?: boolean;
  allowCriticReview?: boolean;
  allowWorkspaces?: boolean;
  allowMemory?: boolean;
  allowContextPacks?: boolean;
  allowConsensusMode?: boolean;
  allowEscalationChain?: boolean;
  allowRepairLab?: boolean;
  allowTaskDecomposer?: boolean;
  allowBestOfN?: boolean;
  allowVerifier?: boolean;
  allowPipelineLab?: boolean;
  allowCostEnsemble?: boolean;
  allowRolePack?: boolean;
  allowImageGeneration?: boolean;
  allowHelperVision?: boolean;
  allowTextToSpeech?: boolean;
  allowPlugins?: boolean;
};

type PlanClearableField = (typeof PLAN_CLEARABLE_FIELDS)[number];

export type UpdatePlanRequest = Partial<
  Omit<CreatePlanRequest, PlanFileCapField | PlanClearableField>
> & {
  /** null clears the limit (unlimited) or the description; omitted leaves it unchanged. */
  [Field in PlanClearableField]?: CreatePlanRequest[Field] | null;
} & {
  /** `DEFAULT` drops the plan's own cap, so the platform default applies again. */
  [Field in PlanFileCapField]?: number | null | typeof PLAN_FILE_CAP_DEFAULT;
};

export type UpdatePlanModelAccessRequest = {
  models: PlanModelAccessInput[];
  modelAccessMode?: PlanModelAccessMode;
  allowedCostClasses?: string[];
};

export type ReorderPlansRequest = {
  orderedIds: string[];
};

export type PlanUserIds = {
  userIds: string[];
};

// ─── Entitlements (self) ──────────────────────────────────────────────────────

export type EntitlementFeatureGates = {
  allowCompareMode: boolean;
  allowJudgeMode: boolean;
  allowResearchMode: boolean;
  allowCriticReview: boolean;
  allowWorkspaces: boolean;
  allowMemory: boolean;
  allowContextPacks: boolean;
  allowConsensusMode: boolean;
  allowEscalationChain: boolean;
  allowRepairLab: boolean;
  allowTaskDecomposer: boolean;
  allowBestOfN: boolean;
  allowVerifier: boolean;
  allowPipelineLab: boolean;
  allowCostEnsemble: boolean;
  allowRolePack: boolean;
  allowImageGeneration: boolean;
  allowHelperVision: boolean;
  allowTextToSpeech: boolean;
  allowPlugins: boolean;
};

export type EntitlementPlan = {
  id: string;
  slug: string;
  name: string;
  isTrial: boolean;
  trialEndsAt: string | null;
  isTrialExpired: boolean;
  featureGates: EntitlementFeatureGates;
  limits: EntitlementPlanLimits;
};

export type EntitlementPlanLimits = {
  dailyTokens: number | null;
  weeklyTokens: number | null;
  monthlyTokens: number | null;
  chatsPerDay: number | null;
  messagesPerDay: number | null;
  workspaceConnections: number | null;
  contextPacks: number | null;
  memoryItems: number | null;
  /** Seconds. null = unlimited, 0 = video disabled (ADR-122). Absent from an older auth-service. */
  maxVideoSeconds?: number | null;
  /** Plugin installs and own MCP servers. null = unlimited, 0 = disabled. */
  maxInstalledPlugins?: number | null;
  maxUserMcpServers?: number | null;
  maxPluginCallsPerDay?: number | null;
  /** Thread creations per UTC month and for the life of the account. null = no cap, 0 = none. */
  maxThreadGenerationsPerMonth?: number | null;
  maxThreadGenerationsLifetime?: number | null;
  /** Deep research jobs per UTC month (null = no cap, 0 = none) and the size of one job. Absent from an older auth-service. */
  deepResearchJobsPerMonth?: number | null;
  deepResearchJobSize?: DeepResearchJobSize;
  /** Price of one job above the monthly count, micro-USD; null/absent = the global price. */
  deepResearchOveragePriceMicroUsd?: number | null;
};

// One enforced token window. `limit: null` is unlimited, `0` is disabled —
// they are not interchangeable.
export type EntitlementQuotaWindow = {
  window: QuotaWindowKind;
  limit: number | null;
  used: number;
};

export type EntitlementQuota = {
  dailyLimit: number;
  used: number;
  remaining: number;
  // Day, week and month. Optional because an older auth-service build sends
  // none — that must read as day-only, never as "no limits".
  windows?: EntitlementQuotaWindow[];
  unlimited: boolean;
  adminBypass: boolean;
};

/** What the price version the user is on gives each month. Never holds the money limit. */
export type PlanTerms = {
  priceVersion: number;
  monthlyCreditMicroUsd: string;
};

export type UserEntitlements = {
  userId: string;
  role: UserRole;
  isAdmin: boolean;
  permissions: string[];
  plan: EntitlementPlan | null;
  /** Null or absent: not known, so the user's own plan card shows no credit amount. */
  planTerms?: PlanTerms | null;
  /** The plan's state per product feature (ADR-242). Absent reads as HIDDEN. */
  featureAccess?: Partial<FeatureAccessMap>;
  modelAccessMode?: PlanModelAccessMode;
  /** The classes an `ALLOW_COST_CLASSES` plan opens. Absent from an older auth-service. */
  allowedCostClasses?: string[];
  /** Models the plan's credit does not cover (ADR-350); `*` means every model. */
  hiddenModels?: string[];
  allowedModels: PlanModelAccessView[];
  allowedProviders: string[];
  quota: EntitlementQuota;
};

// ─── Plan form state ──────────────────────────────────────────────────────────

export type PlanFormState = {
  featureAccess: FeatureAccessMap;
  /** Blank = no cap, 0 = none. */
  maxThreadGenerationsPerMonth: string;
  maxThreadGenerationsLifetime: string;
  /** Blank = no cap, 0 = none. */
  deepResearchJobsPerMonth: string;
  /** USD as typed; blank = the platform default. */
  deepResearchMaxCostPerJob: string;
  /** May the plan start a job paid from credit; null = never set (sent as nothing). */
  deepResearchStartAllowed: boolean | null;
  /** Days a report is kept, as typed: blank = the plan's default, 0 = never deleted. */
  deepResearchRetentionDays: string;
  deepResearchJobSize: DeepResearchJobSize;
  /** Dollars, blank = the global price. */
  deepResearchOveragePriceUsd: string;
  name: string;
  slug: string;
  description: string;
  displayOrder: string;
  isPublic: boolean;
  isTrial: boolean;
  /** Trial length in days, as typed. Only sent when `isTrial` is on. */
  trialDurationDays: string;
  dailyTokenQuota: string;
  weeklyTokenQuota: string;
  monthlyTokenQuota: string;
  monthlyProviderCostCeilingMicroUsd: string;
  /** The credit share as a percentage, as typed; sent as `paygCreditPercentBps`. */
  creditSharePercent: string;
  /** The limit share as a percentage, as typed; `null` when auth does not send the field. */
  costLimitSharePercent: string | null;
  maxChatsPerDay: string;
  maxMessagesPerDay: string;
  maxWorkspaceConnections: string;
  maxContextPacks: string;
  maxMemoryItems: string;
  maxVideoSeconds: string;
  maxInstalledPlugins: string;
  maxUserMcpServers: string;
  /** Blank = unlimited, 0 = disabled. */
  maxPluginCallsPerDay: string;
  /** Blank = the platform default (not sent), `unlimited` = no cap, 0 = off. */
  maxFileGenerationsPerDay: string;
  maxFileTransformsPerDay: string;
  creditConnectorFreeRequestsPerMonth: string;
  /** Dollars, as typed. Blank = no meter. */
  creditConnectorFreeBudgetUsd: string;
  /** Dollars per million output tokens, as typed. Blank = no limit. */
  creditConnectorFreeMaxModelOutputUsd: string;
  /** Tokens, as typed. Blank = no cap, 0 = refuse every platform-paid call. */
  maxInputTokensPerCall: string;
  maxOutputTokensPerCall: string;
  /** Dollars, as typed. Blank = no cap. */
  maxCostPerCallUsd: string;
  allowCompareMode: boolean;
  allowJudgeMode: boolean;
  allowResearchMode: boolean;
  allowCriticReview: boolean;
  allowWorkspaces: boolean;
  allowMemory: boolean;
  allowContextPacks: boolean;
  allowConsensusMode: boolean;
  allowEscalationChain: boolean;
  allowRepairLab: boolean;
  allowTaskDecomposer: boolean;
  allowBestOfN: boolean;
  allowVerifier: boolean;
  allowPipelineLab: boolean;
  allowCostEnsemble: boolean;
  allowRolePack: boolean;
  allowImageGeneration: boolean;
  allowHelperVision: boolean;
  allowTextToSpeech: boolean;
  allowPlugins: boolean;
};

/**
 * Field errors by form field. The two free-allowance dollar fields are checked under the names the
 * API uses for the converted amounts (micro-USD), so an error can arrive under either spelling.
 */
export type PlanFormAliasFields = {
  creditConnectorFreeBudgetMicroUsd: string;
  creditConnectorFreeMaxModelOutputMicroUsd: string;
  maxCostPerCallMicroUsd: string;
  deepResearchOveragePriceMicroUsd: string;
  deepResearchMaxCostMicroUsdPerJob: string;
  deepResearchStartAllowed: boolean | null;
  deepResearchRetentionDays: string;
  paygCreditPercentBps: string;
  costLimitPercentBps: string;
};

/** The plan form's two files-per-day fields. */
export type PlanFileCapField = (typeof PLAN_FILE_CAP_FIELDS)[number];

export type PlanFormFieldErrors = Partial<
  Record<keyof PlanFormState | keyof PlanFormAliasFields, string>
>;

/**
 * What the shares mean in money each month, for the plan form. Every amount is already localized; the
 * component renders and does not compute. `limit` is `null` when nothing bounds the spend,
 * `keepYearly` when the plan has no yearly price.
 */
export type PlanShareEconomics = {
  price: string;
  credit: string;
  limit: string | null;
  keepMonthly: string;
  keepYearly: string | null;
  losesMoney: boolean;
};

export type PlanShareFieldsProps = {
  state: PlanFormState;
  fieldErrors: PlanFormFieldErrors;
  setField: PlanFormProps['setField'];
  economics: PlanShareEconomics | null;
  t: TranslateFunction;
};

export type UsePlanFormResult = {
  state: PlanFormState;
  setField: <K extends keyof PlanFormState>(field: K, value: PlanFormState[K]) => void;
  fieldErrors: PlanFormFieldErrors;
  buildCreateRequest: () => CreatePlanRequest | null;
  buildUpdateRequest: () => UpdatePlanRequest | null;
};

// ─── Model-access editor row state ────────────────────────────────────────────

export type ModelAccessRowState = {
  rowKey: string;
  provider: string;
  model: string;
  isAllowed: boolean;
  allowAsPrimary: boolean;
  allowAsFallback: boolean;
  allowAsJudge: boolean;
  allowInCompare: boolean;
  dailyTokenLimitOverride: string;
};

// ─── Controller hook return shapes ────────────────────────────────────────────

export type UsePlansPageResult = {
  plans: PlanView[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  pendingId: string | null;
  mutationError: Error | null;
  clearMutationError: () => void;
  onActivate: (id: string) => void;
  onDeactivate: (id: string) => void;
  onSetDefault: (id: string) => void;
  onSetPopular: (id: string) => void;
  retirementCandidate: PlanRetirementCandidate | null;
  onRequestRetirement: (plan: PlanRetirementCandidate) => void;
  onCancelRetirement: () => void;
  onConfirmRetirement: () => void;
  onRetry: () => void;
};

export type UsePlanFormPageResult = {
  isEdit: boolean;
  plan: PlanView | null;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isSubmitting: boolean;
  submitError: Error | null;
  form: UsePlanFormResult;
  /** `null` until the plan has an active monthly price to derive a credit from. */
  shareEconomics: PlanShareEconomics | null;
  deepResearchSizeFacts: DeepResearchSizeFacts | null;
  onSubmit: () => void;
  onCancel: () => void;
  onRetry: () => void;
};

export type UseModelAccessPageResult = {
  plan: PlanView | null;
  modelAccessMode: PlanModelAccessMode;
  setModelAccessMode: (mode: PlanModelAccessMode) => void;
  rows: ModelAccessRowState[];
  allowedCostClasses: string[];
  setAllowedCostClasses: (classes: string[]) => void;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isSaving: boolean;
  saveError: Error | null;
  addRow: () => void;
  removeRow: (rowKey: string) => void;
  updateRow: <K extends keyof ModelAccessRowState>(
    rowKey: string,
    field: K,
    value: ModelAccessRowState[K],
  ) => void;
  onSave: () => void;
  onCancel: () => void;
  onRetry: () => void;
};

export type UseEntitlementsResult = {
  entitlements: UserEntitlements | null;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  onRetry: () => void;
};

/**
 * /plan owns the primary "Add credit" call to action, so its controller hook
 * carries the whole credit surface rather than a balance figure alone.
 */
export type UsePlanPageResult = UseEntitlementsResult & {
  featureRows: PlanFeatureRow[];
  credit: UseCreditPageReturn;
  trial: TrialStatusBannerView;
  t: TranslateFunction;
  locale: string;
};

/** /usage reads the wallet but never sells anything, so it needs no top-up flow. */
export type UseUsagePageResult = UseEntitlementsResult & {
  wallet: PaygWalletSnapshot | null;
  t: TranslateFunction;
  locale: string;
  /** The user's own usage split by app. */
  clientUsage: UseMyUsageByClientReturn;
  /** Live, Highlight and Thread meters (ADR-242). */
  featureUsage: UseFeatureUsageResult;
};

// ─── Component prop types ─────────────────────────────────────────────────────

export type PlanFeatureAccessFieldsProps = {
  state: PlanFormState;
  fieldErrors: PlanFormFieldErrors;
  setField: PlanFormProps['setField'];
  t: TranslateFunction;
};

export type PlanFormProps = {
  state: PlanFormState;
  fieldErrors: PlanFormFieldErrors;
  setField: <K extends keyof PlanFormState>(field: K, value: PlanFormState[K]) => void;
  /**
   * What the current shares work out to in money. `null` hides the preview
   * entirely: a guessed price would be worse than no preview at all.
   */
  shareEconomics: PlanShareEconomics | null;
  onSubmit: () => void;
  onCancel: () => void;
  isSubmitting: boolean;
  isEdit: boolean;
  submitErrorMessage: string | null;
  /** What Standard and Large mean today (research settings); optional so a form without them still renders. */
  deepResearchSizeFacts?: DeepResearchSizeFacts | null;
  t: TranslateFunction;
};

export type ModelAccessEditorProps = {
  rows: ModelAccessRowState[];
  modelAccessMode?: PlanModelAccessMode;
  onModelAccessModeChange?: (mode: PlanModelAccessMode) => void;
  allowedCostClasses?: string[];
  onCostClassesChange?: (classes: string[]) => void;
  /**
   * Deployments an administrator has exposed, and therefore the only ones a
   * plan may be given. Optional so the editor still renders while the list is
   * loading; an empty list simply offers nothing to select, which is correct
   * when no model has been exposed yet.
   */
  exposedModels?: Array<{ provider: string; modelKey: string; displayName: string }>;
  addRow: () => void;
  removeRow: (rowKey: string) => void;
  updateRow: <K extends keyof ModelAccessRowState>(
    rowKey: string,
    field: K,
    value: ModelAccessRowState[K],
  ) => void;
  onSave: () => void;
  onCancel: () => void;
  isSaving: boolean;
  saveErrorMessage: string | null;
  t: TranslateFunction;
};

export type UsageMeterProps = {
  quota: EntitlementQuota;
  /**
   * The pay-as-you-go wallet, rendered as a first-class sibling of the token
   * bar. Optional so read-only call sites (and existing tests) keep working —
   * omitted, the meter is exactly the token-only meter it always was.
   */
  wallet?: PaygWalletSnapshot | null;
  t: TranslateFunction;
  /** The app language, for dates and numbers. */
  locale: string;
};

export type PlanFeatureGatesProps = {
  featureGates?: EntitlementFeatureGates;
  t: TranslateFunction;
};

export type PlanLimitsProps = {
  limits: EntitlementPlanLimits;
  t: TranslateFunction;
  locale: string;
};

export type ModelAccessSummaryInput = {
  accessMode?: PlanModelAccessMode;
  costClasses: readonly string[];
  hiddenModels: readonly string[];
  hasListedModels: boolean;
};

export type ModelAccessSummary = {
  /** Null: the list of models says it all. */
  messageKey: string | null;
  costClasses: string[];
};

export type AllowedModelsListProps = {
  models: PlanModelAccessView[];
  /** Absent from an older auth-service, and then an empty list still reads as every model. */
  accessMode?: PlanModelAccessMode;
  costClasses?: string[];
  hiddenModels?: string[];
  t: TranslateFunction;
  locale: string;
};

export type PlanRowProps = {
  plan: PlanView;
  pendingId: string | null;
  onActivate: (id: string) => void;
  onDeactivate: (id: string) => void;
  onSetDefault: (id: string) => void;
  onSetPopular: (id: string) => void;
  onRetire: (id: string, name: string) => void;
  onEditHref: string;
  onModelAccessHref: string;
  onPricesHref: string;
  t: TranslateFunction;
  locale: string;
};

export type PlanCardProps = {
  featureRows: PlanFeatureRow[];
  plan: EntitlementPlan;
  /** Where the free trial stands; hidden for any plan that is not a running or ended trial. */
  trial: TrialStatusBannerView;
  t: TranslateFunction;
  locale: string;
};

/** What the admin "Add trial days" action reports back. */
export type AddTrialDaysResult = {
  userId: string;
  /** The trial's new end, ISO-8601. */
  expiresAt: string;
  /** Whole days from now to `expiresAt`, rounded up. */
  daysRemaining: number;
};

/** What one Deep research job size means today, read from the live research settings. Null = not readable. */
export type DeepResearchSizeMeaning = { searches: number; pages: number; minutes: number };
export type DeepResearchSizeFacts = Record<DeepResearchJobSize, DeepResearchSizeMeaning | null>;

export type PlanDeepResearchFieldsProps = PlanFeatureAccessFieldsProps & {
  /** The live numbers behind Standard and Large; absent or null while loading or when the admin may not read them. */
  sizeFacts?: DeepResearchSizeFacts | null;
};
