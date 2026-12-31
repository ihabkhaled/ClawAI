import { useState } from 'react';

import { PortalDeepResearchPriceRules } from '@/components/billing/portal-deep-research-price-rules';
import { PortalPricingStageNotice } from '@/components/billing/portal-pricing-stage-notice';
import { DeepResearchBudgetPicker } from '@/components/research/deep/deep-research-budget-picker';
import { DeepResearchOptionList } from '@/components/research/deep/deep-research-option-list';
import { DeepResearchRetentionLine } from '@/components/research/deep/deep-research-retention-line';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { DeepResearchConsentDialogProps } from '@/types/deep-research-jobs.types';
import { clampBudget, pickedBudgetOf } from '@/utilities/deep-research-budget.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/**
 * Asked every time a job is paid for from credit (never remembered). With the server's budget terms
 * the person picks a budget and "Hold and start" sends exactly it; an older server shows the flat
 * price. The numbers come from the server's allowance, not from this page.
 */
export function DeepResearchConsentDialog({
  t,
  locale,
  open,
  budget,
  extraJob = false,
  price,
  isStarting,
  onConfirm,
  onClose,
  options = null,
  quote = null,
}: DeepResearchConsentDialogProps): React.ReactElement {
  // Reset to the server's start value each time the box opens.
  const [picked, setPicked] = useState<{ start: number; value: number } | null>(null);
  const startValue = budget?.initialMicroUsd ?? 0;
  // With extras offered, the server's quote sets the range.
  const choice =
    budget === null || options === null
      ? budget
      : { ...budget, minMicroUsd: options.minMicroUsd, maxMicroUsd: options.maxMicroUsd };
  const dragged = pickedBudgetOf(picked, budget ?? undefined);
  const value = choice === null ? 0 : clampBudget(choice, dragged);
  let title = t('deepResearchJobs.consent.title');
  let body =
    price === ''
      ? t('deepResearchJobs.consent.bodyNoPrice')
      : t('deepResearchJobs.consent.body', { price });
  let confirmLabel =
    price === ''
      ? t('deepResearchJobs.consent.confirmNoPrice')
      : t('deepResearchJobs.consent.confirm', { price });
  if (budget !== null) {
    title = t('deepResearchJobs.budget.title');
    body = t(extraJob ? 'deepResearchJobs.budget.bodyExtra' : 'deepResearchJobs.budget.body');
    confirmLabel = t('deepResearchJobs.budget.confirm', {
      price: formatEstimatedUsd(value, locale),
    });
  }
  if (budget !== null && quote !== null) {
    title = t('deepResearchJobs.quote.title');
    body = t('deepResearchJobs.quote.body');
  }
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-testid="deep-research-consent">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        {choice === null || options === null ? null : (
          <DeepResearchOptionList t={t} locale={locale} options={options} />
        )}
        {choice === null ? null : (
          <DeepResearchBudgetPicker
            t={t}
            locale={locale}
            choice={choice}
            value={value}
            onChange={(next) => setPicked({ start: startValue, value: next })}
          />
        )}
        <DeepResearchRetentionLine t={t} days={quote?.retentionDays} />
        <PortalPricingStageNotice />
        <PortalDeepResearchPriceRules />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={isStarting}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => onConfirm(budget === null ? undefined : value)}
            isLoading={isStarting}
            data-testid="deep-research-consent-confirm"
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
