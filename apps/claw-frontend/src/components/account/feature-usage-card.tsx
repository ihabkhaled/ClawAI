import Link from 'next/link';
import type { ReactElement } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { FeatureUsageCardProps } from '@/types/feature-usage.types';

/** Live minutes, Highlight videos and Thread creations, as far as this account sees them. */
export function FeatureUsageCard({
  lines,
  manageLinks,
  t,
}: FeatureUsageCardProps): ReactElement | null {
  if (lines.length === 0 && manageLinks.length === 0) {
    return null;
  }
  return (
    <Card className="max-w-xl min-w-0" data-testid="feature-usage-card">
      <CardHeader>
        <CardTitle className="text-lg">{t('featureAccess.usage.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3">
        {lines.map((line) => (
          <div
            key={line.feature}
            className="flex flex-col gap-1 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="font-medium">{t(line.nameKey)}</span>
            {line.href === undefined ? (
              <span className="text-muted-foreground tabular-nums">
                {t(line.valueKey, line.valueParams)}
              </span>
            ) : (
              <Link href={line.href} className="text-primary touch:py-2 underline">
                {t(line.valueKey, line.valueParams)}
              </Link>
            )}
          </div>
        ))}
        {manageLinks.map((link) => (
          <Link
            key={link.feature}
            href={link.href}
            className="text-primary touch:py-2 text-sm underline"
          >
            {t(link.labelKey)}
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
