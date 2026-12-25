import type { ReactElement } from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { AUTOMATIC_REFUND_STATE_LABEL_KEYS } from '@/constants/admin-refunds.constants';
import type { TopupRefundCardProps } from '@/types';
import { formatMinorAmount } from '@/utilities';

/** What was refunded of one bought-credit payment. Read only: it offers no action. */
export function TopupRefundCard({ transaction, locale, t }: TopupRefundCardProps): ReactElement {
  const money = (amountMinor: number | null): string =>
    amountMinor === null
      ? t('adminTopupRefunds.unknown')
      : formatMinorAmount(amountMinor, transaction.currency, locale);
  const amounts = [
    { label: t('adminTopupRefunds.paid'), value: money(transaction.paidAmountMinor) },
    { label: t('adminTopupRefunds.refunded'), value: money(transaction.refundedAmountMinor) },
    { label: t('adminTopupRefunds.pending'), value: money(transaction.pendingAmountMinor) },
    { label: t('adminTopupRefunds.unspent'), value: money(transaction.unspentAmountMinor) },
    { label: t('adminTopupRefunds.refundable'), value: money(transaction.refundableAmountMinor) },
  ];

  return (
    <Card data-testid="topup-refund-card">
      <CardContent className="min-w-0 space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <code className="bg-muted max-w-full truncate rounded px-2 py-1 text-xs" dir="ltr">
            {transaction.id}
          </code>
          <span className="border-border rounded-full border px-2 py-0.5 text-xs">
            {transaction.gateway}
          </span>
          {transaction.refundedAmountMinor >= transaction.paidAmountMinor ? (
            <span className="border-border bg-muted rounded-full border px-2 py-0.5 text-xs">
              {t('adminTopupRefunds.refundedInFull')}
            </span>
          ) : null}
          {transaction.automaticRefund === null ? null : (
            <span className="border-destructive text-destructive rounded-full border px-2 py-0.5 text-xs">
              {t(AUTOMATIC_REFUND_STATE_LABEL_KEYS[transaction.automaticRefund])}
            </span>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <div className="min-w-0">
            <dt className="text-muted-foreground text-xs">{t('adminRefunds.user')}</dt>
            <dd className="truncate font-medium" title={transaction.userId}>
              {transaction.userId}
            </dd>
          </div>
          {amounts.map((amount) => (
            <div key={amount.label} className="min-w-0">
              <dt className="text-muted-foreground text-xs">{amount.label}</dt>
              <dd className="font-medium">{amount.value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground text-xs">
          {t('adminRefunds.capturedOn')}: {new Date(transaction.capturedAt).toLocaleString(locale)}
        </p>
      </CardContent>
    </Card>
  );
}
