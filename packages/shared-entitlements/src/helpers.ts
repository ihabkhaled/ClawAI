import {
  type FeatureAccessDecision,
  type ModelCostClass,
  type Permission,
  PlanModelAccessMode,
  type ProductFeature,
  resolveFeatureAccess,
} from '@claw/shared-types';
import { ALL_MODELS_HIDDEN_KEY } from '@claw/shared-constants';
import { CREDIT_UNLOCKABLE_FEATURES } from './credit-unlockable-features.constants';
import {
  type BoughtCreditOptions,
  ModelUsageType,
  type PlanFeature,
  type UserEntitlements,
} from './types';

const DENY_ALL_ROUTING_KEY = '__CLAW_PLAN_DENY_ALL__';

// ADMIN implicitly holds every permission.
export function hasPermission(ent: UserEntitlements, permission: Permission): boolean {
  return ent.isAdmin ? true : ent.permissions.includes(permission);
}

export function hasPlanFeature(ent: UserEntitlements, feature: PlanFeature): boolean {
  if (ent.isAdmin) {
    return true;
  }
  return ent.hasPaygCredit === true && CREDIT_UNLOCKABLE_FEATURES.has(feature)
    ? true
    : Object.entries(ent.plan?.featureGates ?? {}).some(
        ([gate, enabled]) => gate === feature && enabled === true,
      );
}

/**
 * One spelling per (provider, model): `PROVIDER/bare-model`. The same rule as `modelMatchKey` in
 * @claw/shared-utilities, repeated here so this package keeps its two dependencies.
 */
export function planModelKey(provider: string, model: string): string {
  const bare = model
    .trim()
    .toLowerCase()
    .replace(/^models\//u, '')
    .replace(/:cloud$/u, '');
  return `${provider.trim().toUpperCase()}/${bare}`;
}

/** The plan's monthly model credit plus unspent bought credit is too small for this model (ADR-350). Never true for an admin. */
export function isModelHiddenByPlan(
  ent: UserEntitlements,
  provider: string,
  model: string,
): boolean {
  const hidden = ent.isAdmin ? [] : (ent.hiddenModels ?? []);
  return hidden.includes(ALL_MODELS_HIDDEN_KEY) || hidden.includes(planModelKey(provider, model));
}

/** The plan rows that say no to a model as the main one: off, or not for primary use. The open modes read no rows. */
export function planRefusedRows(ent: UserEntitlements): UserEntitlements['allowedModels'] {
  const readsRows =
    ent.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES ||
    ent.modelAccessMode === PlanModelAccessMode.ALLOW_LIST;
  return ent.isAdmin || !readsRows
    ? []
    : ent.allowedModels.filter((row) => !(row.isAllowed && row.allowAsPrimary));
}

/**
 * A plan row under ANY of these provider names says no to the model as the main one. One model can be asked for as
 * `GEMINI` or `IMAGE_GEMINI`, and `isModelAllowedForUsage` reads the row of one name only, so a caller that knows
 * several names asks this first: a refusal is never outvoted by a name without a row. The open modes read no rows.
 */
export function isModelRefusedByPlanRow(
  ent: UserEntitlements,
  providers: readonly string[],
  model: string,
): boolean {
  const keys = new Set(providers.map((provider) => planModelKey(provider, model)));
  return planRefusedRows(ent).some((row) => keys.has(planModelKey(row.provider, row.model)));
}

/** Bought credit pays for this model although the plan's cost classes leave it out (ADR-350). */
export function isModelUnlockedByCredit(
  ent: UserEntitlements,
  provider: string,
  model: string,
): boolean {
  return ent.creditUnlockedModels?.includes(planModelKey(provider, model)) ?? false;
}

/**
 * The class half of a cost-class plan: the class is on the plan, or bought credit opens this one model. The latter
 * counts only when the caller says the user's wallet hold pays for the call (`honourBoughtCredit`): a platform-paid
 * or automatic pick never does.
 */
export function isCostClassOpen(
  ent: UserEntitlements,
  provider: string,
  model: string,
  costClass: ModelCostClass | null | undefined,
  options: BoughtCreditOptions = {},
): boolean {
  return (
    costClass !== undefined &&
    costClass !== null &&
    ((ent.allowedCostClasses ?? []).includes(costClass) ||
      (options.honourBoughtCredit === true && isModelUnlockedByCredit(ent, provider, model)))
  );
}

// Is the given provider/model allowed for a usage type? ADMIN bypasses.
export function isModelAllowedForUsage(
  ent: UserEntitlements,
  provider: string,
  model: string,
  usage: ModelUsageType,
  costClass?: ModelCostClass,
  options: BoughtCreditOptions = {},
): boolean {
  if (ent.isAdmin) {
    return true;
  }
  if (isModelHiddenByPlan(ent, provider, model)) {
    return false;
  }
  // Open only because of bought credit, so only a call the user's wallet hold pays may use it, in every access mode.
  if (options.honourBoughtCredit !== true && isModelUnlockedByCredit(ent, provider, model)) {
    return false;
  }
  if (
    ent.modelAccessMode === PlanModelAccessMode.ALLOW_ALL ||
    ent.modelAccessMode === PlanModelAccessMode.LEGACY_UNRESTRICTED
  ) {
    return true;
  }
  if (ent.modelAccessMode === PlanModelAccessMode.DENY_ALL) {
    return false;
  }
  const entry = ent.allowedModels.find((m) => m.provider === provider && m.model === model);
  if (ent.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES) {
    if (!isCostClassOpen(ent, provider, model, costClass, options)) {
      return false;
    }
    if (entry) {
      if (!entry.isAllowed) return false;
      switch (usage) {
        case ModelUsageType.PRIMARY:
          return entry.allowAsPrimary;
        case ModelUsageType.FALLBACK:
          return entry.allowAsFallback;
        case ModelUsageType.JUDGE:
          return entry.allowAsJudge;
        default:
          return entry.allowInCompare;
      }
    }
    return true;
  }
  if (ent.modelAccessMode === undefined && ent.allowedModels.length === 0) {
    return true;
  }
  const allowListEntry = ent.allowedModels.find(
    (m) => m.provider === provider && m.model === model && m.isAllowed,
  );
  if (!allowListEntry) {
    return false;
  }
  switch (usage) {
    case ModelUsageType.PRIMARY:
      return allowListEntry.allowAsPrimary;
    case ModelUsageType.FALLBACK:
      return allowListEntry.allowAsFallback;
    case ModelUsageType.JUDGE:
      return allowListEntry.allowAsJudge;
    case ModelUsageType.COMPARE:
      return allowListEntry.allowInCompare;
  }
}

// Flatten allowed models to "provider/model" keys the router can filter on.
// Empty is reserved for explicit/legacy unrestricted access.
export function allowedModelKeys(ent: UserEntitlements): string[] {
  if (
    ent.modelAccessMode === PlanModelAccessMode.ALLOW_ALL ||
    ent.modelAccessMode === PlanModelAccessMode.LEGACY_UNRESTRICTED ||
    (ent.modelAccessMode === undefined && ent.allowedModels.length === 0)
  ) {
    return [];
  }
  const keys = ent.allowedModels
    .filter((model) => model.isAllowed)
    .map((model) => `${model.provider}/${model.model}`);
  return keys.length === 0 ? [DENY_ALL_ROUTING_KEY] : keys;
}

/**
 * The per-day/per-account ceiling for one product limit, in the shape callers
 * pass to a repository: a number to enforce, or `null` for unlimited.
 *
 * THIS EXISTS BECAUSE `?? 0` IS WRONG HERE, AND WAS WRONG IN SIX PLACES.
 *
 * `null` on a plan limit means UNLIMITED — it is the value every paid tier
 * carries for `chatsPerDay`, `messagesPerDay`, `contextPacks`, `memoryItems`
 * and `workspaceConnections`. `??` only falls back on `null`/`undefined`, so
 * `limits.chatsPerDay ?? 0` turns "unlimited" into `0`, and `0` means DISABLED.
 * Every Pro, Team, Scale and Unlimited customer was refused their first thread
 * with `PLAN_DAILY_CHAT_LIMIT_EXCEEDED` — the most expensive plans were the
 * only ones broken, because they are the only ones that use `null`.
 *
 * The three states are genuinely distinct and must stay that way:
 * - `isAdmin`            → `null`, unlimited, never metered
 * - plan limit is `null` → `null`, unlimited by plan
 * - NO plan at all       → `0`, disabled, because an account with no plan has
 *                          no allowance to spend. This is the ONLY case `0` is
 *                          the right answer, and it is why the coalesce looked
 *                          plausible.
 */
export function resolvePlanLimit(
  ent: Pick<UserEntitlements, 'isAdmin' | 'plan'>,
  select: (limits: NonNullable<UserEntitlements['plan']>['limits']) => number | null,
): number | null {
  if (ent.isAdmin) {
    return null;
  }
  return !ent.plan ? 0 : select(ent.plan.limits);
}

/**
 * May this user start new work on a product feature? `platformOpen` is the calling
 * service's own platform switch. Never call it for reading or managing content the
 * user already made, or for a public Thread route.
 */
export function resolveEntitlementFeatureAccess(
  ent: Pick<UserEntitlements, 'isAdmin' | 'permissions' | 'featureAccess'>,
  feature: ProductFeature,
  platformOpen: boolean,
): FeatureAccessDecision {
  return resolveFeatureAccess({
    feature,
    isAdmin: ent.isAdmin,
    permissions: ent.permissions,
    planState: Object.entries(ent.featureAccess ?? {}).find(([key]) => key === feature)?.[1],
    platformOpen,
  });
}
