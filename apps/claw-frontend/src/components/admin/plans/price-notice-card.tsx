'use client';

import type { ReactElement } from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { usePriceNoticeStatus } from '@/hooks/plans/use-price-notice-status';
import type { TranslateFunction } from '@/types';

export function PriceNoticeCard({ t }: { t: TranslateFunction }): ReactElement | null {
  const { lines, isError } = usePriceNoticeStatus();

  if (!isError && lines.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-1 p-4 text-sm">
        <h2 className="font-medium">{t('adminPlans.priceNotice.title')}</h2>
        {isError ? (
          <p className="text-destructive" role="alert">
            {t('adminPlans.priceNotice.loadFailed')}
          </p>
        ) : null}
        {lines.map((line) => (
          <p
            key={line.id}
            className={line.isWarning ? 'text-destructive' : 'text-muted-foreground'}
          >
            {line.text}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
