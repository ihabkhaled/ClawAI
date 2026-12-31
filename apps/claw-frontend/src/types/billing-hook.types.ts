import type { BillingGateway, BillingInterval, BillingReturnPhase } from '@/enums/billing.enum';
import type {
  BillingPlan,
  BillingUsage,
  ChargeNotice,
  CheckoutGatewayView,
  CurrentSubscription,
  InvoiceView,
  PaymentMethodView,
  ProrationQuoteView,
  GatewayCheckoutSession,
} from '@/types/billing.types';
import type { UseCreditPageReturn } from '@/types/credit-hook.types';
import type { CreditNotice } from '@/types/credit-notice.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { EntitlementPlan, PlanTerms } from '@/types/plan.types';

export type UseBillingPlansReturn = {
  plans: BillingPlan[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
};

export type UseBillingGatewaysReturn = {
  gateways: CheckoutGatewayView[];
  isLoading: boolean;
  isError: boolean;
};

export type UseCurrentSubscriptionReturn = {
  // null is a valid, non-error state: a free user has no subscription.
  subscription: CurrentSubscription | null;
  isLoading: boolean;
  isError: boolean;
};

export type UseBillingUsageReturn = {
  usage: BillingUsage | null;
  isLoading: boolean;
  isError: boolean;
};

export type UseStartCheckoutReturn = {
  startCheckout: (input: CheckoutStartInput) => void;
  isPending: boolean;
  // Surfaced as a dismissable banner as well as a toast. A silent mutation
  // failure on a payment screen is a delivery blocker.
  error: string | null;
  clearError: () => void;
  gatewaySession: GatewayCheckoutSession | null;
  closeGateway: () => void;
  completeGateway: () => Promise<void>;
};

export type CheckoutStartInput = {
  planId: string;
  billingInterval: string;
  gateway: string;
};

export type CheckoutMutationInput = CheckoutStartInput & {
  idempotencyKey: string;
};

export type UseBillingCheckoutPageReturn = {
  t: TranslateFunction;
  plan: BillingPlan | null;
  // The localized ESTIMATE.
  formattedPrice: string | null;
  // The canonical price, stated alongside it. Checkout is the one surface where
  // both figures always appear: a visitor about to pay needs to see the real
  // amount, not only an approximation of it.
  canonicalPrice: string | null;
  // The currency the selected gateway settles in, from the server. Null means
  // it settles in the plan's own currency.
  settlementCurrency: string | null;
  // The sentence to print about that charge, already resolved. Null when the
  // displayed price is already the settlement price and nothing needs saying.
  chargeNotice: ChargeNotice | null;
  gateways: CheckoutGatewayView[];
  hasAvailableGateways: boolean;
  gateway: BillingGateway;
  setGateway: (gateway: BillingGateway) => void;
  isLoading: boolean;
  hasCatalogError: boolean;
  canCheckout: boolean;
  checkout: UseStartCheckoutReturn;
  handleCheckout: () => void;
};

export type PlanChangeRequest = { targetPlanId: string; billingInterval: string };

export type UsePlanChangeReturn = {
  quote: ProrationQuoteView | null;
  requestQuote: (input: PlanChangeRequest) => void;
  confirmChange: (gateway: string) => void;
  isQuoting: boolean;
  isConfirming: boolean;
  error: string | null;
  clearError: () => void;
  reset: () => void;
  gatewaySession: GatewayCheckoutSession | null;
  closeGateway: () => void;
  completeGateway: () => Promise<void>;
};

export type UseBillingInvoicesReturn = {
  invoices: InvoiceView[];
  isLoading: boolean;
  isError: boolean;
  download: (id: string, number: string) => void;
  pendingId: string | null;
  isDownloadError: boolean;
};

export type UsePaymentMethodsReturn = {
  methods: PaymentMethodView[];
  isLoading: boolean;
  isError: boolean;
  startSetup: () => void;
  isSetupPending: boolean;
  remove: (id: string) => void;
  // Per-row, not per-page: a single isMutating flag would disable every row
  // while one is being deleted.
  pendingId: string | null;
  error: string | null;
  clearError: () => void;
  gatewaySession: GatewayCheckoutSession | null;
  closeGateway: () => void;
  completeGateway: () => Promise<void>;
};

export type UseCancelSubscriptionReturn = {
  cancel: () => void;
  resume: () => void;
  endNow: () => void;
  isCancelPending: boolean;
  isResumePending: boolean;
  isEndNowPending: boolean;
  error: string | null;
  clearError: () => void;
};

export type UseBillingViewStateReturn = {
  interval: BillingInterval;
  setInterval: (interval: BillingInterval) => void;
  gateway: BillingGateway;
  setGateway: (gateway: BillingGateway) => void;
  // The plan the user is considering. Non-null opens the quote dialog.
  targetPlan: BillingPlan | null;
  openPlanChange: (plan: BillingPlan) => void;
  closePlanChange: () => void;
  isCancelOpen: boolean;
  setIsCancelOpen: (open: boolean) => void;
  isEndNowOpen: boolean;
  setIsEndNowOpen: (open: boolean) => void;
};

export type UseBillingPageReturn = {
  assignedPlan: EntitlementPlan | null;
  ownPlanSlug: string | null;
  planTerms: PlanTerms | null;
  subscription: UseCurrentSubscriptionReturn;
  usage: UseBillingUsageReturn;
  invoices: UseBillingInvoicesReturn;
  gateways: UseBillingGatewaysReturn;
  paymentMethods: UsePaymentMethodsReturn;
  planChange: UsePlanChangeReturn;
  /** The subscription is unread, so no purchase may start. */
  isCheckoutBlocked: boolean;
  /** Paid time is running: picking a plan is a quoted change, not a new purchase. */
  hasSubscription: boolean;
  isIntervalSwitchBlocked: boolean;
  plans: UseBillingPlansReturn;
  checkout: UseStartCheckoutReturn;
  cancellation: UseCancelSubscriptionReturn;
  view: UseBillingViewStateReturn;
  // The pay-as-you-go wallet, its ledger and the top-up flow. /billing SHOWS
  // them; /plan owns the primary "Add credit" button. Both read the same query,
  // so the two pages cannot disagree about the balance.
  credit: UseCreditPageReturn;
  freeCreditNotice: CreditNotice | null;
  isTrialEnded: boolean;
  // Chosen by the page controller: a user with no subscription starts a fresh
  // checkout, an existing subscriber goes through quote -> confirm.
  selectPlan: (plan: BillingPlan) => void;
  confirmPlanSelection: () => void;
  t: TranslateFunction;
  locale: string;
};

export type UsePaypalReturnReturn = {
  phase: BillingReturnPhase;
};
