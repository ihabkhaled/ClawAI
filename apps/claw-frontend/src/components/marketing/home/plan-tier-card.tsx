'use client';

import { DisplayRoundingPolicy } from '@claw/shared-types';
import Link from 'next/link';

import { PlanFeatureGates } from '@/components/account/plan-feature-gates';
import { PlanUsageNote } from '@/components/billing/plan-usage-note';
import { ScrollRegion } from '@/components/common/scroll-region';
import { PlanDeepResearchLine } from '@/components/feature-access/plan-deep-research-line';
import { PlanFeatureRowList } from '@/components/feature-access/plan-feature-rows';
import { PlanVideoLine } from '@/components/feature-access/plan-video-line';
import { PlanHighlightLine } from '@/components/marketing/home/plan-highlight-line';
import { buttonVariants } from '@/components/ui/button';
import { ROUTES } from '@/constants';
import { CHECKOUT_URL_INTERVAL_PARAM } from '@/constants/billing.constants';
import { BillingInterval } from '@/enums/billing.enum';
import { useLocalizedMoney } from '@/hooks/display-currency/use-localized-money';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PublicPlanCardProps } from '@/types/public-pricing.types';
import { computeIntervalDiscountPercent } from '@/utilities/billing.utility';
import { formatCreditRatePercent, microUsdToMinor } from '@/utilities/credit.utility';
import { localizeHref } from '@/utilities/locale.utility';
import { localizePlanDescription } from '@/utilities/plan-description.utility';
import { planFeatureRows } from '@/utilities/plan-feature-rows.utility';
import {
  formatPlanQuota,
  isFreePlan,
  resolvePlanMonthlyCreditMicroUsd,
  resolvePlanPrice,
} from '@/utilities/pricing-catalog.utility';

export function PlanTierCard({
  plan,
  interval,
  highlightLimits,
}: PublicPlanCardProps): React.ReactElement {
  const { t, locale } = useTranslation();
  // Free is a fact of the plan, not of the selected term: the catalogue gives it a $0 monthly price
  // and no longer terms, so on those it keeps showing that $0 and its sign-up button.
  const isFree = isFreePlan(plan);
  const price = resolvePlanPrice(plan, isFree ? BillingInterval.MONTHLY : interval);
  // Localized from the CANONICAL amount, never from a converted figure stored
  // anywhere. A conversion failure renders the canonical price rather than
  // blanking the card.
  const localizedPrice = useLocalizedMoney(price?.amountMinor ?? 0, price?.currency ?? 'USD');
  const creditMicroUsd = resolvePlanMonthlyCreditMicroUsd(plan);
  // The connector credit, localized too — but at PRECISE_USAGE, not the
  // COMMERCIAL_PRICE the plan price uses.
  //
  // A price rounds to whatever reads naturally because nobody is promised an
  // exact figure by a plan card. A credit allowance is a promise: rounding
  // 123.30 up to 125 would advertise more connector credit than the plan
  // actually grants, and the wallet would then look short.
  const localizedCredit = useLocalizedMoney(
    microUsdToMinor(creditMicroUsd),
    'USD',
    DisplayRoundingPolicy.PRECISE_USAGE,
  );
  const creditRatePercent = formatCreditRatePercent(plan.paygCreditPercentBps);
  const cadenceKey = `marketing.pricing.cadence.${interval}`;
  const disabled = t('billing.quota.disabled');
  const unlimited = t('billing.quota.unlimited');
  const checkoutRoute = `${ROUTES.BILLING_CHECKOUT}?plan=${encodeURIComponent(plan.slug)}&interval=${CHECKOUT_URL_INTERVAL_PARAM[interval]}`;
  const returnRoute = isFree ? ROUTES.CHAT : checkoutRoute;
  const discountPercent = computeIntervalDiscountPercent(plan, interval);

  return (
    <article
      className={cn(
        'border-border bg-card flex h-full min-h-[22rem] flex-col rounded-lg border p-6',
        // The badge follows the marketing decision, not the signup grant. One
        // flag used to serve both, so the badge landed on whichever plan new
        // signups happened to receive.
        plan.isPopular && 'border-primary ring-primary/30 shadow-sm ring-1',
      )}
    >
      {plan.isPopular ? (
        <span className="bg-primary text-primary-foreground mb-3 self-start rounded-full px-2.5 py-0.5 text-xs font-medium">
          {t('marketing.pricing.mostPopular')}
        </span>
      ) : null}

      <ScrollRegion
        testId="plan-copy-scroll"
        label={plan.name}
        className="focus-visible:ring-ring h-24 overflow-y-auto overscroll-contain pe-2 focus-visible:ring-2 focus-visible:outline-none"
      >
        <h2 className="text-foreground text-lg font-semibold">{plan.name}</h2>
        {plan.description === null ? null : (
          <p dir="auto" className="text-muted-foreground mt-1 text-sm">
            {localizePlanDescription(plan.description, locale)}
          </p>
        )}
      </ScrollRegion>

      <p className="mt-6 flex items-baseline gap-1">
        <span className="text-foreground text-3xl font-bold tracking-tight">
          {price === null ? t('billing.plans.unavailableForInterval') : localizedPrice.text}
        </span>
        {price === null || isFree ? null : (
          <span className="text-muted-foreground text-sm">{t(cadenceKey)}</span>
        )}
      </p>
      {localizedPrice.canonicalText !== null && price !== null && !isFree ? (
        <p className="text-muted-foreground mt-1 text-xs">
          {t('marketing.currency.convertedFrom').replace('{amount}', localizedPrice.canonicalText)}
        </p>
      ) : null}
      {discountPercent > 0 && price !== null && !isFree ? (
        <p className="text-primary mt-1 text-xs font-medium">
          {t('marketing.pricing.savePercent', { percent: discountPercent })}
        </p>
      ) : null}

      {plan.isTrial && plan.trialDurationDays !== null ? (
        <p className="text-muted-foreground mt-1 text-xs" data-testid="plan-trial-length">
          {t('marketing.pricing.trialLength', { days: plan.trialDurationDays })}
        </p>
      ) : null}

      <dl className="text-muted-foreground mt-6 space-y-2.5 text-xs">
        <div className="flex justify-between gap-2">
          <dt>{t('marketing.pricing.modelAccessLabel')}</dt>
          <dd className="text-foreground text-end font-medium">
            {(plan.allowedCostClasses ?? [])
              .map((costClass) => t(`adminPlans.modelAccess.costClass.${costClass}`))
              .join(', ') || t('marketing.pricing.modelAccessNone')}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('userPlan.dailyLimitLabel')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.dailyTokenQuota, disabled, unlimited, locale)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('adminPlans.form.weeklyTokenQuota')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.weeklyTokenQuota, disabled, unlimited, locale)}
          </dd>
        </div>
        {/* Beside the daily-token row, because the two allowances are spent
            together by a cloud answer. The figure is DERIVED from this plan's
            own monthly price and rate, never stored and never written into i18n
            copy — an allowance duplicated across thirteen locale files drifts
            the first time an operator edits one of them, and one stored per plan
            drifts the first time the price changes without it. The rate is shown
            underneath so the number has a visible reason. */}
        <div className="flex justify-between gap-2">
          <dt>{t('marketing.pricing.paygCreditLabel')}</dt>
          <dd className="text-foreground text-end font-medium">
            <bdi className="tabular-nums">
              {creditMicroUsd > 0 ? localizedCredit.text : t('marketing.pricing.paygCreditNone')}
            </bdi>
            {creditMicroUsd > 0 && localizedCredit.canonicalText !== null ? (
              <span className="text-muted-foreground block font-normal">
                {t('marketing.currency.convertedFrom').replace(
                  '{amount}',
                  localizedCredit.canonicalText,
                )}
              </span>
            ) : null}
            {creditMicroUsd > 0 ? (
              <span className="text-muted-foreground block font-normal">
                {t('marketing.pricing.paygCreditRate', { percent: creditRatePercent })}
              </span>
            ) : null}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('userPlan.monthlyLimitLabel')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.monthlyTokenQuota, disabled, unlimited, locale)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('userPlan.chatsLimitLabel')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.maxChatsPerDay, disabled, unlimited, locale)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('adminPlans.form.maxMessagesPerDay')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.maxMessagesPerDay, disabled, unlimited, locale)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('adminPlans.form.maxWorkspaceConnections')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.maxWorkspaceConnections, disabled, unlimited, locale)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('adminPlans.form.maxContextPacks')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.maxContextPacks, disabled, unlimited, locale)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t('adminPlans.form.maxMemoryItems')}</dt>
          <dd className="text-foreground font-medium">
            {formatPlanQuota(plan.maxMemoryItems, disabled, unlimited, locale)}
          </dd>
        </div>
      </dl>

      <div className="mt-3">
        <PlanUsageNote t={t} />
      </div>

      <div className="border-border/60 mt-6 space-y-2 border-t pt-5">
        <PlanHighlightLine limits={highlightLimits} />
        <PlanFeatureRowList
          rows={planFeatureRows({
            featureAccess: plan.featureAccess,
            maxThreadGenerationsPerMonth: plan.maxThreadGenerationsPerMonth,
            maxThreadGenerationsLifetime: plan.maxThreadGenerationsLifetime,
          })}
          t={t}
        />
        <PlanDeepResearchLine
          jobsPerMonth={plan.deepResearchJobsPerMonth}
          overagePriceMicroUsd={plan.deepResearchOveragePriceMicroUsd}
          payAsYouGo={plan.deepResearchPayAsYouGo}
          retentionDays={plan.deepResearchRetentionDays}
        />
        <PlanVideoLine isFree={isFree} t={t} />
        <PlanFeatureGates featureGates={plan.featureGates} t={t} />
      </div>

      {/* `mt-auto` on the link alone pushed it down only when the card had room
          to spare. A plan carrying all sixteen features has none, so the margin
          collapsed to nothing and the button sat flush against the last feature.
          The padding is the floor the auto margin grows from. */}
      <div className="border-border/60 mt-auto shrink-0 border-t pt-6">
        <Link
          href={localizeHref(
            `${ROUTES.REGISTER}?returnTo=${encodeURIComponent(returnRoute)}`,
            locale,
          )}
          aria-disabled={price === null}
          className={cn(
            buttonVariants({ variant: plan.isPopular ? 'default' : 'outline' }),
            'h-12 w-full cursor-pointer text-center leading-tight whitespace-normal',
            price === null && 'pointer-events-none opacity-50',
          )}
        >
          {isFree ? t('marketing.pricing.ctaFree') : t('marketing.pricing.ctaPaid')}
        </Link>
      </div>
    </article>
  );
}
