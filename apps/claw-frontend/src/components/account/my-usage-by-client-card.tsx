import type { ReactElement } from 'react';

import { ClientSplitTable } from '@/components/common/client-split-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { MyUsageByClientCardProps } from '@/types/client-surface.types';

/** Where the user's own usage came from: web, VS Code or the command line. */
export function MyUsageByClientCard({ usage, t, locale }: MyUsageByClientCardProps): ReactElement {
  return (
    <Card className="max-w-3xl min-w-0" data-testid="my-usage-by-client">
      <CardHeader>
        <CardTitle className="text-lg">{t('clientSurface.myHeading')}</CardTitle>
        <CardDescription>{t('clientSurface.myDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        {usage.isLoading ? (
          <p className="text-muted-foreground text-sm">{t('userUsage.loading')}</p>
        ) : null}
        {usage.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            <span>{t('clientSurface.splitError')}</span>
            <Button type="button" size="sm" variant="outline" onClick={usage.refetch}>
              {t('common.retry')}
            </Button>
          </div>
        ) : null}
        {usage.lines === null || usage.isError ? null : (
          <ClientSplitTable lines={usage.lines} t={t} locale={locale} />
        )}
      </CardContent>
    </Card>
  );
}
