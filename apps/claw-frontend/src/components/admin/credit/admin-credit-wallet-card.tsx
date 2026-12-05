'use client';

import type { ReactElement } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { AdminCreditWalletCardProps } from '@/types/admin-credit-components.types';
import { formatMicroUsd } from '@/utilities/credit.utility';

export function AdminCreditWalletCard({
  wallet,
  userId,
  locale,
  t,
}: AdminCreditWalletCardProps): ReactElement {
  const rows =
    wallet === null
      ? []
      : ([
          ['adminCredit.wallet.purchased', wallet.purchasedMicroUsd],
          ['adminCredit.wallet.grant', wallet.grantMicroUsd],
          ['adminCredit.wallet.reserved', wallet.reservedMicroUsd],
          ['adminCredit.wallet.available', wallet.availableMicroUsd],
        ] as const);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('adminCredit.wallet.title')}</CardTitle>
        {userId === null ? null : <p className="text-muted-foreground text-xs">{userId}</p>}
      </CardHeader>
      <CardContent>
        {wallet === null ? (
          <p className="text-muted-foreground text-sm">{t('adminCredit.wallet.empty')}</p>
        ) : (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {rows.map(([labelKey, microUsd]) => (
              <div key={labelKey} className="contents">
                <dt className="text-muted-foreground">{t(labelKey)}</dt>
                <dd className="text-end font-medium">{formatMicroUsd(microUsd, locale)}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
