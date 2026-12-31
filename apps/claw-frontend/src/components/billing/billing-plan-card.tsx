'use client';

import { DisplayRoundingPolicy } from '@claw/shared-types';
import { Check } from 'lucide-react';
import type { ReactElement } from 'react';

import { PlanFeatureGates } from '@/components/account/plan-feature-gates';
import { PlanUsageNote } from '@/components/billing/plan-usage-note';
import { PlanDeepResearchLine } from '@/components/feature-access/plan-deep-research-line';
import { PlanFeatureRowList } from '@/components/feature-access/plan-feature-rows';
import { PlanVideoLine } from '@/components/feature-access/plan-video-line';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BillingInterval } from '@/enums/billing.enum';
import { useLocalizedMoney } from '@/hooks/display-currency/use-localized-money';
import { useTranslation } from '@/lib/i18n';
import type { BillingPlanCardProps } from '@/types/billing-component.types';
import {
  computeIntervalDiscountPercent,
  computeYearlySavingMinor,
  findPlanPrice,
  formatQuotaLimit,
} from '@/utilities/billing.utility';
import {
  formatCreditRatePercent,
  microUsdToMinor,
  monthlyCreditFromPlan,
} from '@/utilities/credit.utility';
import { localizePlanDescription } from '@/utilities/plan-description.utility';
import { planFeatureRows } from '@/utilities/plan-feature-rows.utility';

export function BillingPlanCard({
  plan,
  interval,
  isCurrent,
  heldCreditMicroUsd,
  onSelect,
  isPending,
  isCheckoutBlocked = false,
  t,
}: BillingPlanCardProps): ReactElement {
  const { locale } = useTranslation();
  const isNoCostPlan =
    plan.prices.length > 0 && plan.prices.every((planPrice) => planPrice.amountMinor === 0);
  // A plan that costs nothing costs nothing for every period, whichever rows it has.
  const price =
    findPlanPrice(plan, interval) ?? (isNoCostPlan ? (plan.prices.at(0) ?? null) : null);
  const savingMinor = interval === BillingInterval.YEARLY ? computeYearlySavingMinor(plan) : 0;
  // Localized from the CANONICAL price. The amount a checkout will actually
  // charge comes from the server's own quote, never from anything here.
  const localizedPrice = useLocalizedMoney(price?.amountMinor ?? 0, price?.currency ?? 'USD');
  const localizedSaving = useLocalizedMoney(savingMinor, price?.currency ?? 'USD');
  // The user's own plan shows what their price version grants, never what today's price would.
  const isOwnPlan = heldCreditMicroUsd !== undefined;
  const creditMicroUsd = isOwnPlan
    ? (heldCreditMicroUsd ?? 0)
    : monthlyCreditFromPlan(
        findPlanPrice(plan, BillingInterval.MONTHLY)?.amountMinor ?? 0,
        plan.paygCreditPercentBps ?? 0,
      );
  const creditRatePercent = formatCreditRatePercent(plan.paygCreditPercentBps ?? 0);
  // PRECISE_USAGE, not the COMMERCIAL_PRICE the price above uses. A price may
  // round to whatever reads naturally; an allowance is a promise, and rounding
  // it up advertises more credit than the plan grants.
  const localizedCredit = useLocalizedMoney(
    microUsdToMinor(creditMicroUsd),
    'USD',
    DisplayRoundingPolicy.PRECISE_USAGE,
  );
  const discountPercent = computeIntervalDiscountPercent(plan, interval);
  const showsDiscountBadge = discountPercent > 0 && price !== null && price.amountMinor > 0;

  return (
    <Card className={isCurrent ? 'border-primary' : undefined}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <CardTitle className="text-lg">{plan.name}</CardTitle>
        {isCurrent ? <Badge>{t('billing.plans.current')}</Badge> : null}
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        {plan.description === null ? null : (
          <p dir="auto" className="text-muted-foreground text-sm">
            {localizePlanDescription(plan.description, locale)}
          </p>
        )}

        {/* A plan with no price for the selected interval is shown as
            unavailable rather than free (unless every price it has is zero) — a missing price is a catalog gap, and
            rendering it as "0" would advertise something we cannot sell. */}
        <p className="text-2xl font-semibold">
          {price === null ? t('billing.plans.unavailableForInterval') : localizedPrice.text}
        </p>
        {localizedPrice.canonicalText === null ? null : (
          <p className="text-muted-foreground -mt-3 text-xs">
            {t('marketing.currency.convertedFrom').replace(
              '{amount}',
              localizedPrice.canonicalText,
            )}
          </p>
        )}

        {savingMinor > 0 && price !== null ? (
          <p className="text-muted-foreground text-xs">
            {t('billing.plans.yearlySaving', {
              amount: localizedSaving.text,
            })}
          </p>
        ) : null}

        {/* The connector credit this plan grants each month, the same figure
            and the same derivation the public pricing card shows. DERIVED from
            the plan's own monthly price and rate, never stored and never
            written into i18n copy: an allowance duplicated across thirteen
            locale files drifts the first time an operator edits one, and one
            stored per plan drifts the first time the price changes without it.

            Always the MONTHLY price even while the card shows yearly figures,
            because the grant lands monthly — reading the yearly amount here
            would advertise twelve times the credit. */}
        {creditMicroUsd > 0 ? (
          <div className="grid grid-cols-1 gap-0.5">
            <p className="text-muted-foreground text-xs">
              {t('marketing.pricing.paygCreditLabel')}
            </p>
            <p className="text-sm font-medium">
              <bdi className="tabular-nums">{localizedCredit.text}</bdi>
            </p>
            {localizedCredit.canonicalText === null ? null : (
              <p className="text-muted-foreground text-xs">
                {t('marketing.currency.convertedFrom').replace(
                  '{amount}',
                  localizedCredit.canonicalText,
                )}
              </p>
            )}
            {isOwnPlan ? null : (
              <p className="text-muted-foreground text-xs">
                {t('marketing.pricing.paygCreditRate', { percent: creditRatePercent })}
              </p>
            )}
          </div>
        ) : null}

        {showsDiscountBadge ? (
          <p className="text-primary text-xs font-medium">
            {t('marketing.pricing.savePercent', { percent: discountPercent })}
          </p>
        ) : null}

        <ul className="grid grid-cols-1 gap-1 text-sm">
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('billing.plans.dailyTokens', {
                value: formatQuotaLimit(plan.dailyTokenQuota, t, locale),
              })}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('adminPlans.form.weeklyTokenQuota')}:{' '}
              {formatQuotaLimit(plan.weeklyTokenQuota, t, locale)}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('billing.plans.monthlyTokens', {
                value: formatQuotaLimit(plan.monthlyTokenQuota, t, locale),
              })}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('billing.plans.chatsPerDay', {
                value: formatQuotaLimit(plan.maxChatsPerDay, t, locale),
              })}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('adminPlans.form.maxMessagesPerDay')}:{' '}
              {formatQuotaLimit(plan.maxMessagesPerDay, t, locale)}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('adminPlans.form.maxWorkspaceConnections')}:{' '}
              {formatQuotaLimit(plan.maxWorkspaceConnections, t, locale)}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('adminPlans.form.maxContextPacks')}:{' '}
              {formatQuotaLimit(plan.maxContextPacks, t, locale)}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Check className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>
              {t('adminPlans.form.maxMemoryItems')}:{' '}
              {formatQuotaLimit(plan.maxMemoryItems, t, locale)}
            </span>
          </li>
        </ul>

        <PlanUsageNote t={t} />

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
        <PlanVideoLine isFree={isNoCostPlan} t={t} />
        <PlanFeatureGates featureGates={plan.featureGates} t={t} />

        {!isCurrent && !isNoCostPlan ? (
          <Button
            type="button"
            className="w-full"
            disabled={isPending || isCheckoutBlocked || price === null}
            onClick={() => onSelect(plan)}
          >
            {t('billing.plans.selectCta')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
