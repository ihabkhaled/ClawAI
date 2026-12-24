import type { DeepResearchJobSize, FeatureAccessMap } from '@claw/shared-types';

import type {
  BillingGateway,
  BillingInterval,
  PlanFeature,
  SubscriptionStatus,
} from '@/enums/billing.enum';
import type { EntitlementFeatureGates } from '@/types/plan.types';

// Field names mirror the backend DTOs verbatim. Renaming one on the way in is
// how date and money rendering breaks silently: new Date(undefined) is
// "Invalid Date", and typecheck cannot catch it because the FE type stays
// internally consistent.

export type BillingPlanPrice = {
  billingInterval: BillingInterval;
  currency: string;
  // Integer minor units. The browser never computes an authoritative amount —
  // it only formats this one.
  amountMinor: number;
  planPriceVersionId: string;
};

export type BillingPlan = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isDefault: boolean;
  prices: BillingPlanPrice[];
  // null means unlimited; 0 means disabled. Never collapse them in the UI.
  dailyTokenQuota: number | null;
  weeklyTokenQuota: number | null;
  monthlyTokenQuota: number | null;
  maxChatsPerDay: number | null;
  maxMessagesPerDay: number | null;
  maxWorkspaceConnections: number | null;
  maxContextPacks: number | null;
  maxMemoryItems: number | null;
  featureGates?: EntitlementFeatureGates;
  /** Product features and the monthly Thread allowance, when the service sends them. */
  featureAccess?: Partial<FeatureAccessMap>;
  maxThreadGenerationsPerMonth?: number | null;
  maxThreadGenerationsLifetime?: number | null;
  /**
   * Deep research jobs per month (null = no cap, 0 = none), the size of one job and the price of one past the count in micro-USD.
   * Served only once Deep research has launched; an older service, or one before launch, sends none.
   */
  deepResearchJobsPerMonth?: number | null;
  deepResearchJobSize?: DeepResearchJobSize;
  deepResearchOveragePriceMicroUsd?: number | null;
  /** What one included job may spend (micro-USD), from the plan; absent from an older server. */
  deepResearchMaxCostMicroUsdPerJob?: number | null;
  // Connector-credit rate in basis points. Optional because an older
  // payment-service omits it; 0 and absent both mean "grants none", and the
  // card says so rather than deriving a figure from undefined.
  paygCreditPercentBps?: number;
  features: BillingPlanFeature[];
};

export type BillingPlanFeature = {
  feature: PlanFeature;
  accessMode: string;
  limit: number | null;
  window: string | null;
};

export type CurrentSubscription = {
  id: string;
  planId: string;
  planSlug: string;
  planName: string;
  status: SubscriptionStatus;
  billingInterval: BillingInterval;
  currency: string;
  amountMinor: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  // Present only while PAST_DUE — drives the grace banner.
  gracePeriodEndsAt: string | null;
  // The plan a scheduled downgrade will move to at period end.
  scheduledPlanSlug: string | null;
  scheduledEffectiveAt: string | null;
};

export type UsageWindow = {
  used: number;
  // null means unlimited.
  limit: number | null;
  remaining: number | null;
  // Tokens given back in this window for a file that could not be made through our fault (ADR-319).
  // `used` is already net of them. Absent from an older auth-service during a deployment: read as 0.
  refunded?: number;
  periodKey: string;
};

export type BillingUsage = {
  day: UsageWindow;
  week: UsageWindow;
  month: UsageWindow;
  // Provider-cost budgets are internal and are NEVER sent to a normal user;
  // the field exists only for the admin dashboard.
  features: FeatureAllowance[];
};

export type FeatureAllowance = {
  feature: PlanFeature;
  allowed: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  window: string | null;
};

export type ProrationQuoteView = {
  quoteId: string;
  targetPlanSlug: string;
  currency: string;
  unusedCurrentCreditMinor: number;
  targetRemainingChargeMinor: number;
  amountDueMinor: number;
  isScheduledForPeriodEnd: boolean;
  scheduledEffectiveAt: string | null;
  expiresAt: string;
};

export type CheckoutSessionView = {
  id: string;
  status: string;
  gateway: string;
  // What the gateway will actually charge, already FX-converted server-side.
  chargeAmountMinor: number;
  chargeCurrency: string;
  hostedCheckoutUrl: string | null;
  expiresAt: string;
};

export type PaymentMethodSetupSessionView = {
  id: string;
  status: string;
  gateway: string;
  hostedCheckoutUrl: string | null;
  expiresAt: string;
};

export type PaymobCompletionView = {
  status: string;
  subscriptionId: string | null;
  paymentMethodPending: boolean;
};

export type GatewayCheckoutSession =
  CheckoutSessionView | (PaymentMethodSetupSessionView & { purpose: 'PAYMENT_METHOD_SETUP' });

export type PaymobPixelCredentials = {
  publicKey: string;
  clientSecret: string;
};

export type InvoiceView = {
  id: string;
  number: string;
  status: string;
  currency: string;
  totalMinor: number;
  issuedAt: string;
  paidAt: string | null;
  hostedInvoiceUrl: string | null;
};

export type PaymentMethodView = {
  id: string;
  gateway: string;
  brand: string | null;
  last4: string | null;
  expiryMonth: number | null;
  expiryYear: number | null;
  isDefault: boolean;
};

export type CheckoutGatewayView = {
  gateway: BillingGateway;
  mode: string;
  publicIdentifier: string | null;
  // The currency this gateway settles in, straight from the server, or null
  // when it settles in the plan's own currency. Never derived here: a UI that
  // guesses a gateway's currency from its published support list ends up
  // promising a settlement the merchant account cannot perform.
  //
  // Optional because an older payment-service omits it, and a checkout that
  // stays silent about the charge currency is better than one that invents it.
  settlementCurrency?: string | null;
};

export type GatewayConfigFieldView = {
  key: string;
  configured: boolean;
};

export type GatewayAdminView = {
  gateway: BillingGateway;
  isEnabled: boolean;
  mode: string;
  fields: GatewayConfigFieldView[];
  options: { currency?: string; webhookUrl?: string };
  updatedAt: string;
};

export type GatewayConfigUpdate = {
  isEnabled?: boolean;
  mode?: string;
  credentials?: Record<string, string>;
  options?: { currency?: string; webhookUrl?: string };
};

// A sentence about the charge currency, resolved server-side facts first and
// translated at render. The key is chosen where the facts are known; the TSX
// only prints it.
export type ChargeNotice = {
  key: string;
  params: Record<string, string>;
};
