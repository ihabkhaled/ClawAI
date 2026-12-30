import Link from 'next/link';
import { useState } from 'react';

import { PortalDeepResearchPriceRules } from '@/components/billing/portal-deep-research-price-rules';
import { PortalPricingStageNotice } from '@/components/billing/portal-pricing-stage-notice';
import { DeepResearchBudgetPicker } from '@/components/research/deep/deep-research-budget-picker';
import { DeepResearchDisclosureDialog } from '@/components/research/deep/deep-research-disclosure-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CREDIT_TOPUP_QUERY_KEY, CREDIT_TOPUP_QUERY_VALUE } from '@/constants/credit.constants';
import {
  DEEP_RESEARCH_GATE_BODY_KEYS,
  DEEP_RESEARCH_OTHER_MODELS_SHOWN,
  DEEP_RESEARCH_GATE_TITLE_KEYS,
} from '@/constants/deep-research-chat.constants';
import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchGateDialogProps } from '@/types/deep-research-chat.types';
import { pickedBudgetOf } from '@/utilities/deep-research-budget.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/**
 * The box before a Deep research send. Warnings (weak model, allowance), the paid confirmation shown
 * every time with the server's price, and the refusals with the top-up link.
 */
export function DeepResearchGateDialog({
  gate,
  open,
  onConfirm,
  onClose,
  disclosure,
}: DeepResearchGateDialogProps): React.ReactElement | null {
  const { t, locale } = useTranslation();
  // The budget the person drags to; it resets whenever the box opens on a new start value.
  const [picked, setPicked] = useState<{ start: number; value: number } | null>(null);
  if (disclosure !== undefined && disclosure.check !== null) {
    return <DeepResearchDisclosureDialog t={t} locale={locale} disclosure={disclosure} />;
  }
  if (gate === null) {
    return null;
  }
  const budget = gate.budget;
  const budgetValue = pickedBudgetOf(picked, budget);
  const price = budget === undefined ? (gate.price ?? '') : formatEstimatedUsd(budgetValue, locale);
  const isPaid = gate.kind === DeepResearchGateKind.PAID;
  const canStart = isPaid || gate.kind === DeepResearchGateKind.WARN;
  let confirmLabel = t('deepResearchChat.gate.startAnyway');
  if (budget !== undefined) {
    confirmLabel = t('deepResearchJobs.budget.confirm', { price });
  } else if (isPaid) {
    confirmLabel = t('deepResearchChat.gate.payAndStart', { price });
  }
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-testid="deep-research-gate">
        <DialogHeader>
          <DialogTitle>
            {budget === undefined
              ? t(DEEP_RESEARCH_GATE_TITLE_KEYS[gate.kind], { price })
              : t('deepResearchJobs.budget.title')}
          </DialogTitle>
          {gate.kind === DeepResearchGateKind.BLOCKED ? null : (
            <DialogDescription>
              {budget === undefined
                ? t(DEEP_RESEARCH_GATE_BODY_KEYS[gate.kind], { price })
                : t('deepResearchJobs.budget.body')}
            </DialogDescription>
          )}
        </DialogHeader>
        {budget === undefined ? null : (
          <DeepResearchBudgetPicker
            t={t}
            locale={locale}
            choice={budget}
            value={budgetValue}
            onChange={(next) => setPicked({ start: budget.initialMicroUsd, value: next })}
          />
        )}
        {gate.reportWords === undefined ? null : (
          <p className="text-muted-foreground text-xs" data-testid="deep-research-gate-words">
            {t('deepResearchChat.gate.reportWords', {
              words: new Intl.NumberFormat(locale).format(gate.reportWords),
            })}
          </p>
        )}
        {gate.notices.length > 0 ? (
          <ul className="flex flex-col gap-2 text-sm">
            {gate.notices.map((notice) => (
              <li
                key={notice.key}
                className="border-warning/40 bg-warning/10 rounded-md border p-2"
              >
                {t(notice.key, notice.params)}
              </li>
            ))}
          </ul>
        ) : null}
        {canStart ? (
          <>
            <PortalPricingStageNotice />
            <PortalDeepResearchPriceRules />
          </>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            {canStart ? t('common.cancel') : t('common.close')}
          </Button>
          {gate.kind === DeepResearchGateKind.NO_CREDIT ? (
            <Button asChild>
              <Link href={`${ROUTES.PLAN}?${CREDIT_TOPUP_QUERY_KEY}=${CREDIT_TOPUP_QUERY_VALUE}`}>
                {t('deepResearchChat.gate.topUp')}
              </Link>
            </Button>
          ) : null}
          {canStart && gate.smallerReportOffered === true ? (
            <Button
              variant="outline"
              onClick={() =>
                onConfirm({
                  smallerReport: true,
                  ...(budget === undefined ? {} : { budgetMicroUsd: budgetValue }),
                })
              }
              data-testid="deep-research-gate-smaller"
            >
              {gate.smallerReportWords === undefined
                ? t('deepResearchChat.gate.smallerReport')
                : t('deepResearchChat.gate.smallerReportWords', {
                    words: new Intl.NumberFormat(locale).format(gate.smallerReportWords),
                  })}
            </Button>
          ) : null}
          {canStart
            ? (gate.otherModels ?? []).slice(0, DEEP_RESEARCH_OTHER_MODELS_SHOWN).map((other) => (
                <Button
                  key={`${other.provider}/${other.model}`}
                  variant="outline"
                  onClick={() =>
                    onConfirm({
                      model: { provider: other.provider, model: other.model },
                      ...(budget === undefined ? {} : { budgetMicroUsd: budgetValue }),
                    })
                  }
                  data-testid="deep-research-gate-other-model"
                >
                  <bdi>{t('deepResearchChat.gate.useModel', { model: other.model })}</bdi>
                </Button>
              ))
            : null}
          {canStart ? (
            <Button
              onClick={() =>
                budget === undefined ? onConfirm() : onConfirm({ budgetMicroUsd: budgetValue })
              }
              data-testid="deep-research-gate-confirm"
            >
              {confirmLabel}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
