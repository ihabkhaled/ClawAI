'use client';

import Link from 'next/link';

import { BillingIntervalToggle } from '@/components/billing/billing-interval-toggle';
import { CreditDualConsumptionNotice } from '@/components/billing/credit-dual-consumption-notice';
import { PricingStageNotice } from '@/components/billing/pricing-stage-notice';
import { VideoCreditNotice } from '@/components/billing/video-credit-notice';
import { PlanTierCard } from '@/components/marketing/home/plan-tier-card';
import { Button } from '@/components/ui/button';
import { MARKETING_HOME_PATHS } from '@/constants/marketing-home.constants';
import { usePublicPricing } from '@/hooks/marketing/use-public-pricing';
import type { PricingSectionProps } from '@/types/public-pricing.types';
import { filterPublicPlans } from '@/utilities/pricing-catalog.utility';

export function PricingSection({
  initialPlans,
  highlightPlanLimits,
  compact = false,
  standalone = false,
  showStageNotice = false,
}: PricingSectionProps): React.ReactElement {
  const controller = usePublicPricing(initialPlans);
  const plans = filterPublicPlans(controller.plans, compact);

  return (
    <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl text-center">
        {standalone ? (
          <h1 className="text-foreground text-2xl font-bold tracking-tight sm:text-3xl">
            {controller.t('marketing.home.pricing.title')}
          </h1>
        ) : (
          <h2 className="text-foreground text-2xl font-bold tracking-tight sm:text-3xl">
            {controller.t('marketing.home.pricing.title')}
          </h2>
        )}
        <p className="text-muted-foreground mt-4">{controller.t('marketing.home.pricing.intro')}</p>
      </div>

      {showStageNotice ? <PricingStageNotice className="mx-auto mt-6 max-w-3xl" /> : null}

      <div className="mx-auto mt-8 flex w-fit justify-center">
        <BillingIntervalToggle
          value={controller.interval}
          onChange={controller.selectInterval}
          t={controller.t}
        />
      </div>

      {controller.isLoading ? (
        <p className="text-muted-foreground mt-10 text-center">{controller.t('common.loading')}</p>
      ) : null}
      {controller.isError ? (
        <div className="mt-10 text-center" role="alert">
          <p className="text-destructive">{controller.t('billing.plans.error')}</p>
          <Button type="button" variant="outline" className="mt-4" onClick={controller.retry}>
            {controller.t('common.retry')}
          </Button>
        </div>
      ) : null}
      {!controller.isLoading && !controller.isError && plans.length === 0 ? (
        <p className="text-muted-foreground mt-10 text-center">
          {controller.t('billing.plans.empty')}
        </p>
      ) : null}
      {!controller.isLoading && !controller.isError && plans.length > 0 ? (
        <div className="mt-10 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {plans.map((plan) => (
            <PlanTierCard
              key={plan.id}
              plan={plan}
              interval={controller.interval}
              highlightLimits={highlightPlanLimits?.find((limits) => limits.slug === plan.slug)}
            />
          ))}
        </div>
      ) : null}

      {/* The same disclaimer component, and therefore the same string, that the
          plan page, the billing page, the model selector, the top-up dialog and
          the 402 refusal render. A prospect who reads one promise here and a
          different one after signing up has been mis-sold. */}
      <CreditDualConsumptionNotice t={controller.t} className="mx-auto mt-8 max-w-4xl" />
      <VideoCreditNotice t={controller.t} className="mx-auto mt-3 max-w-4xl" />

      <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm">
        <Link href={MARKETING_HOME_PATHS.FAQ} className="text-primary hover:underline">
          {controller.t('marketing.home.pricing.linkFaq')}
        </Link>
        <Link href={MARKETING_HOME_PATHS.USE_CASES} className="text-primary hover:underline">
          {controller.t('marketing.home.pricing.linkUseCases')}
        </Link>
        <Link
          href={MARKETING_HOME_PATHS.REFUND_CANCELLATION}
          className="text-primary hover:underline"
        >
          {controller.t('marketing.home.pricing.linkRefundPolicy')}
        </Link>
        <Link
          href={MARKETING_HOME_PATHS.DELIVERY_SHIPPING}
          className="text-primary hover:underline"
        >
          {controller.t('marketing.home.pricing.linkDeliveryPolicy')}
        </Link>
      </div>
    </section>
  );
}
