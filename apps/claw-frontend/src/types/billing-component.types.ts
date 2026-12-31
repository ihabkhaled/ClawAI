import type { PaygWalletSnapshot } from '@claw/shared-types';

import type { BillingGateway, BillingInterval } from '@/enums/billing.enum';
import type {
  BillingPlan,
  BillingUsage,
  ChargeNotice,
  CheckoutGatewayView,
  CurrentSubscription,
  FeatureAllowance,
  InvoiceView,
  GatewayCheckoutSession,
  PaymentMethodView,
  ProrationQuoteView,
  UsageWindow,
} from '@/types/billing.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { EntitlementPlanLimits, PlanTerms } from '@/types/plan.types';

export type BillingStatusBannerProps = {
  subscription: CurrentSubscription | null;
  t: TranslateFunction;
  locale: string;
};

export type BillingErrorBannerProps = {
  message: string;
  onDismiss: () => void;
  t: TranslateFunction;
};

export type SubscriptionSummaryCardProps = {
  subscription: CurrentSubscription | null;
  /** Plan held without a subscription (an administrator gave it); null for the free state. */
  assignedPlan: { name: string; limits: EntitlementPlanLimits } | null;
  /** The subscription could not be read: say so, never claim a plan. */
  isError: boolean;
  onCancel: () => void;
  onResume: () => void;
  onEndNow: () => void;
  isCancelPending: boolean;
  isResumePending: boolean;
  isEndNowPending: boolean;
  t: TranslateFunction;
  locale: string;
};

export type BillingIntervalToggleProps = {
  value: BillingInterval;
  onChange: (interval: BillingInterval) => void;
  t: TranslateFunction;
};

export type PlanComparisonGridProps = {
  plans: BillingPlan[];
  subscription: CurrentSubscription | null;
  assignedPlanSlug: string | null;
  /** The plan the user is on per auth, the default plan included. */
  ownPlanSlug: string | null;
  planTerms: PlanTerms | null;
  interval: BillingInterval;
  onSelect: (plan: BillingPlan) => void;
  pendingPlanId: string | null;
  isCheckoutBlocked?: boolean;
  t: TranslateFunction;
};

export type BillingPlanCardProps = {
  plan: BillingPlan;
  interval: BillingInterval;
  isCheckoutBlocked?: boolean;
  isCurrent: boolean;
  /**
   * Set only on the user's own plan: the monthly credit in force in micro-USD, or `null` when it is
   * not known. Absent means another plan, which shows what its active price gives.
   */
  heldCreditMicroUsd?: number | null;
  onSelect: (plan: BillingPlan) => void;
  isPending: boolean;
  t: TranslateFunction;
};

export type UsageWindowBarProps = {
  label: string;
  window: UsageWindow;
  t: TranslateFunction;
  /** The app language, for dates and numbers. */
  locale: string;
};

export type UsageOverviewCardProps = {
  usage: BillingUsage | null;
  isLoading: boolean;
  isError: boolean;
  /**
   * The pay-as-you-go wallet, rendered beside the token windows. Optional so a
   * caller with no wallet in scope still gets the historical card.
   */
  wallet?: PaygWalletSnapshot | null;
  t: TranslateFunction;
  /** The app language, for dates and numbers. */
  locale: string;
};

export type FeatureAllowanceListProps = {
  features: FeatureAllowance[];
  t: TranslateFunction;
  locale: string;
};

export type InvoiceTableProps = {
  invoices: InvoiceView[];
  isLoading: boolean;
  isError: boolean;
  onDownload: (id: string, number: string) => void;
  pendingId: string | null;
  isDownloadError: boolean;
  t: TranslateFunction;
  locale: string;
};

export type PaymentMethodListProps = {
  methods: PaymentMethodView[];
  isLoading: boolean;
  isError: boolean;
  onAdd: () => void;
  isAdding: boolean;
  onRemove: (id: string) => void;
  // Per-row, so removing one card does not disable every other row.
  pendingId: string | null;
  t: TranslateFunction;
};

export type GatewaySelectProps = {
  value: BillingGateway;
  onChange: (gateway: BillingGateway) => void;
  disabled: boolean;
  gateways: CheckoutGatewayView[];
  t: TranslateFunction;
};

export type PlanCheckoutPriceProps = {
  plan: BillingPlan;
  interval: BillingInterval;
  /** The currency the chosen gateway settles in; null when it settles in the plan's own. */
  settlementCurrency: string | null;
  t: TranslateFunction;
  locale: string;
};

export type PlanCheckoutPriceView = {
  text: string;
  chargeNotice: ChargeNotice | null;
};

export type PlanChangeDialogProps = {
  /** The billing period a first purchase is made for. */
  interval: BillingInterval;
  /** True for an existing subscriber: nothing may be confirmed without a quote. */
  isQuoteRequired: boolean;
  /** Why the quote or the checkout failed. */
  errorMessage: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetPlan: BillingPlan | null;
  quote: ProrationQuoteView | null;
  gateway: BillingGateway;
  gateways: CheckoutGatewayView[];
  onGatewayChange: (gateway: BillingGateway) => void;
  onConfirm: () => void;
  isQuoting: boolean;
  isConfirming: boolean;
  t: TranslateFunction;
  locale: string;
};

export type ProrationBreakdownProps = {
  quote: ProrationQuoteView;
  t: TranslateFunction;
  locale: string;
};

export type GatewayCheckoutDialogProps = {
  session: GatewayCheckoutSession | null;
  gateways: CheckoutGatewayView[];
  onClose: () => void;
  onComplete: () => Promise<void>;
  t: TranslateFunction;
};

export type PlanUsageNoteProps = {
  t: TranslateFunction;
};
