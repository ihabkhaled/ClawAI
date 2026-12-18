'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';

import { DeepResearchBudgetPicker } from '@/components/research/deep/deep-research-budget-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CREDIT_TOPUP_QUERY_KEY, CREDIT_TOPUP_QUERY_VALUE } from '@/constants/credit.constants';
import { DEEP_RESEARCH_BUDGET_QUERY_KEY } from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useDeepResearchBuy } from '@/hooks/research/use-deep-research-buy';
import { useTranslation } from '@/lib/i18n';
import { feePercentText } from '@/utilities/deep-research-budget.utility';

/**
 * "Buy Deep research": one extra job with a budget the person picks (the range and the start value
 * are the server's). The budget is held from credit when the job starts, the job stops at it, and
 * what it does not use is refunded. Shown only when the server offers budget terms.
 */
export function DeepResearchBuyCard(): ReactElement | null {
  const { t, locale } = useTranslation();
  const buy = useDeepResearchBuy();
  if (!buy.offered) {
    return null;
  }
  return (
    <Card className="max-w-full min-w-0" data-testid="deep-research-buy">
      <CardHeader>
        <CardTitle className="text-lg">{t('deepResearchJobs.budget.buyTitle')}</CardTitle>
        <CardDescription>
          {t('deepResearchJobs.budget.buyBody', {
            fee: buy.choice === null ? '' : feePercentText(buy.choice.marginBps, locale),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {buy.choice === null ? (
          <>
            <p className="text-muted-foreground text-sm">
              {t('deepResearchJobs.budget.buyNoCredit')}
            </p>
            <Button asChild className="self-start">
              <Link href={`${ROUTES.PLAN}?${CREDIT_TOPUP_QUERY_KEY}=${CREDIT_TOPUP_QUERY_VALUE}`}>
                {t('deepResearchChat.gate.topUp')}
              </Link>
            </Button>
          </>
        ) : (
          <>
            <DeepResearchBudgetPicker
              t={t}
              locale={locale}
              choice={buy.choice}
              value={buy.value}
              onChange={buy.onChange}
            />
            <Button asChild className="self-start" data-testid="deep-research-buy-cta">
              <Link
                href={`${ROUTES.DEEP_RESEARCH}?${DEEP_RESEARCH_BUDGET_QUERY_KEY}=${String(buy.value)}`}
              >
                {t('deepResearchJobs.budget.buyCta')}
              </Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
