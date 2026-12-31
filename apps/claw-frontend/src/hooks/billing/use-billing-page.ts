import { useCallback, useEffect } from 'react';

import { useBillingGateways } from '@/hooks/billing/use-billing-gateways';
import { useBillingInvoices } from '@/hooks/billing/use-billing-invoices';
import { useBillingPlans } from '@/hooks/billing/use-billing-plans';
import { useBillingUsage } from '@/hooks/billing/use-billing-usage';
import { useBillingViewState } from '@/hooks/billing/use-billing-view-state';
import { useCancelSubscription } from '@/hooks/billing/use-cancel-subscription';
import { useCurrentSubscription } from '@/hooks/billing/use-current-subscription';
import { useFreeCreditNotice } from '@/hooks/billing/use-free-credit-notice';
import { usePaymentMethods } from '@/hooks/billing/use-payment-methods';
import { usePlanChange } from '@/hooks/billing/use-plan-change';
import { useStartCheckout } from '@/hooks/billing/use-start-checkout';
import { useCreditPage } from '@/hooks/credit/use-credit-page';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import { useTranslation } from '@/lib/i18n';
import type { UseBillingPageReturn } from '@/types/billing-hook.types';
import type { BillingPlan } from '@/types/billing.types';
import {
  isIntervalSwitchBlocked,
  isPaidPeriodOver,
  isSubscriptionEntitling,
  resolveAssignedPlan,
} from '@/utilities/billing.utility';

// Controller hook for the billing page. It composes the focused hooks and owns
// exactly one decision: whether picking a plan starts a fresh checkout or a
// prorated plan change. Everything else is delegated.
export function useBillingPage(): UseBillingPageReturn {
  const { t, locale } = useTranslation();
  // /billing shows the balance and the ledger; /plan owns the primary "Add
  // credit" button. Both read the same wallet query, so the two pages can never
  // disagree about what is left.
  const credit = useCreditPage();
  const subscription = useCurrentSubscription();
  const usage = useBillingUsage();
  const invoices = useBillingInvoices();
  const gateways = useBillingGateways();
  const paymentMethods = usePaymentMethods();
  const planChange = usePlanChange();
  const plans = useBillingPlans();
  const checkout = useStartCheckout();
  const cancellation = useCancelSubscription();
  const view = useBillingViewState();
  const { entitlements } = useEntitlements();
  // An unknown subscription is not "no subscription": claim nothing until it is read.
  const assignedPlan =
    subscription.isLoading || subscription.isError
      ? null
      : resolveAssignedPlan(subscription.subscription, entitlements?.plan ?? null, plans.plans);
  // Not read yet, or not readable: they may already pay, and a new checkout would charge them twice.
  const isCheckoutBlocked = subscription.isLoading || subscription.isError;
  const { closePlanChange, setIsCancelOpen, setIsEndNowOpen } = view;
  const freeCreditNotice = useFreeCreditNotice({
    planSlug: entitlements?.plan?.slug ?? null,
    wallet: credit.wallet.wallet,
  });

  useEffect(() => {
    const first = gateways.gateways[0];
    if (first !== undefined && !gateways.gateways.some((item) => item.gateway === view.gateway)) {
      view.setGateway(first.gateway);
    }
  }, [gateways.gateways, view]);

  // In grace the plan is bought again; a plan change needs paid time left to prorate.
  const hasSubscription =
    isSubscriptionEntitling(subscription.subscription) &&
    subscription.subscription !== null &&
    !isPaidPeriodOver(subscription.subscription);

  useEffect(() => {
    if (
      checkout.gatewaySession !== null ||
      planChange.gatewaySession !== null ||
      paymentMethods.gatewaySession !== null
    ) {
      closePlanChange();
    }
  }, [
    checkout.gatewaySession,
    paymentMethods.gatewaySession,
    planChange.gatewaySession,
    closePlanChange,
  ]);

  useEffect(() => {
    if (subscription.subscription?.cancelAtPeriodEnd === true && !cancellation.isCancelPending) {
      setIsCancelOpen(false);
    }
  }, [cancellation.isCancelPending, subscription.subscription?.cancelAtPeriodEnd, setIsCancelOpen]);

  useEffect(() => {
    if (subscription.subscription === null && !cancellation.isEndNowPending) {
      setIsEndNowOpen(false);
    }
  }, [cancellation.isEndNowPending, setIsEndNowOpen, subscription.subscription]);

  const selectPlan = useCallback(
    (plan: BillingPlan) => {
      if (isCheckoutBlocked) {
        return;
      }
      checkout.clearError();
      view.openPlanChange(plan);
      // An existing subscriber must see the prorated amount BEFORE anything is
      // charged, so selection only asks for a quote here. A user with no
      // subscription has nothing to prorate against and goes straight to the
      // gateway on confirm.
      if (hasSubscription) {
        planChange.requestQuote({ targetPlanId: plan.id, billingInterval: view.interval });
      }
    },
    [checkout, hasSubscription, isCheckoutBlocked, planChange, view],
  );

  const confirmPlanSelection = useCallback(() => {
    if (view.targetPlan === null || isCheckoutBlocked) {
      return;
    }
    if (hasSubscription) {
      planChange.confirmChange(view.gateway);
      return;
    }
    checkout.startCheckout({
      planId: view.targetPlan.id,
      billingInterval: view.interval,
      gateway: view.gateway,
    });
  }, [checkout, hasSubscription, isCheckoutBlocked, planChange, view]);

  return {
    assignedPlan,
    isCheckoutBlocked,
    hasSubscription,
    ownPlanSlug: entitlements?.plan?.slug ?? null,
    planTerms: entitlements?.planTerms ?? null,
    subscription,
    usage,
    invoices,
    gateways,
    paymentMethods,
    planChange,
    isIntervalSwitchBlocked: isIntervalSwitchBlocked(subscription.subscription, view.interval),
    plans,
    checkout,
    cancellation,
    view,
    credit,
    freeCreditNotice,
    isTrialEnded: entitlements?.plan?.isTrialExpired === true,
    selectPlan,
    confirmPlanSelection,
    t,
    locale,
  };
}
