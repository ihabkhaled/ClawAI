import type {
  AdminCreditMonthConsumption,
  AdminUsageTokenWindow,
  AdminUserInvoiceEntry,
  AdminUserPaidTotal,
  AdminUserPlanAssignment,
  AdminUserPlanOverview,
  AdminUserSubscriptionHistoryEntry,
  AdminUserSubscriptionSnapshot,
  AdminUserSubscriptionStatistics,
  AdminUserUsageStatistics,
} from '@claw/shared-types';

import type { AdminUser } from './audit.types';
import type { TranslateFunction } from './i18n.types';

// ─── Wire shape ─────────────────────────────────────────────────────────────

/** This UTC month's real provider cost beside the plan's money ceiling (REQ-QUOTA-001). Admin only. */
export type AdminUserProviderCost = {
  /** Micro-USD as a decimal string; calls paid from the user's own credit are not in it. */
  spentMicroUsd: string;
  /** `null` = no money ceiling applies; `'0'` = blocked. */
  ceilingMicroUsd: string | null;
  /** `null` when no plan limits this account: no plan, or an administrator. */
  planName: string | null;
};

/** `providerCost` is optional only so a server one release behind cannot break the dialog. */
export type AdminUserUsageStatisticsView = AdminUserUsageStatistics & {
  providerCost?: AdminUserProviderCost;
};

// ─── Hook returns ───────────────────────────────────────────────────────────

/**
 * `GET /admin/users/:userId/usage-statistics`, as the dialog body reads it.
 *
 * `hasTokenUsage` is derived here rather than in the TSX so the body stays pure
 * composition: three windows all reading zero is an EMPTY panel, not a
 * populated one that happens to show zeros, and the distinction decides which
 * copy the operator sees.
 */
export type UseAdminUserUsageReturn = {
  statistics: AdminUserUsageStatisticsView | null;
  hasTokenUsage: boolean;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/**
 * The subscription modal's TWO queries, collapsed into one status.
 *
 * The panel is a single answer assembled from auth-service (plan, grant, trial)
 * and payment-service (subscription, invoices, money). Both are gated on
 * `ADMIN_PLANS_MANAGE`, so either one failing leaves the operator with half a
 * picture and no way to tell which half is missing — the modal therefore
 * reports one loading state and one error state for the pair.
 */
export type UseAdminUserSubscriptionReturn = {
  planOverview: AdminUserPlanOverview | null;
  subscriptionStatistics: AdminUserSubscriptionStatistics | null;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/**
 * Which user each per-row statistics dialog is pointed at, plus whether the
 * signed-in administrator may open it at all.
 *
 * The permission flags live beside the open state because the button and the
 * dialog have to agree: the users PAGE is gated on `ADMIN_USERS_MANAGE`, but
 * neither endpoint behind these panels is. Gating a button on the parent page's
 * permission hands a user-manager a control that 403s on every click.
 */
export type UseUserStatisticsDialogStateReturn = {
  /** True when the actor holds ADMIN_USAGE_VIEW — the usage endpoint's permission. */
  canViewUsage: boolean;
  /** True when the actor holds ADMIN_PLANS_MANAGE — both billing endpoints' permission. */
  canViewSubscription: boolean;
  usageUser: AdminUser | null;
  openUsage: (user: AdminUser) => void;
  closeUsage: () => void;
  subscriptionUser: AdminUser | null;
  openSubscription: (user: AdminUser) => void;
  closeSubscription: () => void;
};

// ─── Dialog component props ─────────────────────────────────────────────────

export type UserUsageDialogProps = {
  open: boolean;
  user: AdminUser | null;
  onClose: () => void;
  t: TranslateFunction;
};

export type UserUsageDialogBodyProps = {
  userId: string;
  t: TranslateFunction;
};

export type UserUsageTokenWindowCardProps = {
  label: string;
  /** Named `usageWindow`, not `window`, so the prop cannot shadow the DOM global. */
  usageWindow: AdminUsageTokenWindow;
  t: TranslateFunction;
};

export type UserUsageProviderCostProps = {
  providerCost: AdminUserProviderCost;
  t: TranslateFunction;
  locale: string;
};

export type UserUsageCreditsTableProps = {
  months: AdminCreditMonthConsumption[];
  t: TranslateFunction;
  locale: string;
};

export type UserSubscriptionDialogProps = {
  open: boolean;
  user: AdminUser | null;
  onClose: () => void;
  t: TranslateFunction;
};

export type UserSubscriptionDialogBodyProps = {
  userId: string;
  t: TranslateFunction;
};

export type UserSubscriptionTrialActionsProps = {
  userId: string;
  t: TranslateFunction;
};

/** One small reasoned-days form: how many days, why, and what is wrong with it. */
export type TrialDaysActionForm = {
  days: string;
  reason: string;
  /** Translation key of the first problem, or null when the form is valid. */
  errorKey: string | null;
  isPending: boolean;
  setDays: (value: string) => void;
  setReason: (value: string) => void;
  submit: () => void;
};

/** Starts one trial action; calls onDone only when the server accepted it. */
export type TrialDaysActionRunner = (days: number, reason: string, onDone: () => void) => void;

export type TrialDaysActionFormViewProps = {
  idPrefix: string;
  form: TrialDaysActionForm;
  daysLabel: string;
  help: string;
  confirmLabel: string;
  t: TranslateFunction;
};

export type UseUserTrialActionsReturn = {
  /** The plan "Set to Free" assigns, or null when none is configured. */
  freePlanName: string | null;
  addDays: TrialDaysActionForm;
  setFree: TrialDaysActionForm;
};

export type UserSubscriptionSummaryProps = {
  planOverview: AdminUserPlanOverview;
  statistics: AdminUserSubscriptionStatistics;
  t: TranslateFunction;
};

/**
 * The price version a user is on and what it gives each month. Admin only. Sent by auth-service once
 * plans carry frozen shares; an older one omits it and the rows are not shown.
 */
export type AdminUserPlanTerms = {
  priceVersion: number;
  monthlyCreditMicroUsd: string;
  /** `null` when nothing bounds the month's spend. */
  monthlyCostLimitMicroUsd: string | null;
};

export type UserSubscriptionPlanDetailsProps = {
  planOverview: AdminUserPlanOverview & { terms?: AdminUserPlanTerms | null };
  t: TranslateFunction;
  locale: string;
};

export type UserSubscriptionCurrentProps = {
  /** `null` for a free account — a valid answer, not an error. */
  subscription: AdminUserSubscriptionSnapshot | null;
  /** Money collected per currency. Never summed across currencies. */
  totalPaidMinor: AdminUserPaidTotal[];
  /**
   * The entitlement grant in force, needed to tell the two no-subscription
   * accounts apart.
   *
   * "No subscription" is not the same statement as "free account". An
   * admin-granted Pro user has no subscription and never will, and describing
   * them as "an ordinary free account" tells an operator the opposite of what
   * the account actually holds.
   */
  assignment: AdminUserPlanAssignment | null;
  t: TranslateFunction;
};

export type UserSubscriptionHistoryTableProps = {
  history: AdminUserSubscriptionHistoryEntry[];
  t: TranslateFunction;
};

export type UserSubscriptionInvoicesTableProps = {
  invoices: AdminUserInvoiceEntry[];
  t: TranslateFunction;
};
