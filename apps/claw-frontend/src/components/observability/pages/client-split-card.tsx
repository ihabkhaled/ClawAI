import type { ReactElement } from 'react';

import { ClientSplitTable } from '@/components/common/client-split-table';
import { QueryState } from '@/components/observability/explorer/query-state';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useObservabilityClients } from '@/hooks/observability/use-observability-clients';
import { useTranslation } from '@/lib/i18n';
import type { ClientSplitCardProps } from '@/types/client-surface.types';

/** "How much of this came from the coding agent", under the page's own period and filters. */
export function ClientSplitCard({ provider, t }: ClientSplitCardProps): ReactElement {
  const { locale } = useTranslation();
  const usage = useObservabilityClients(provider);
  return (
    <Card className="min-w-0" data-testid="client-split-card">
      <CardHeader>
        <CardTitle className="text-base">{t('clientSurface.splitHeading')}</CardTitle>
        <CardDescription>{t('clientSurface.splitDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <QueryState
          isLoading={usage.isLoading}
          isError={usage.isError}
          isEmpty={false}
          onRetry={usage.refetch}
          t={t}
        >
          {usage.lines === null ? null : (
            <ClientSplitTable lines={usage.lines} t={t} locale={locale} />
          )}
        </QueryState>
      </CardContent>
    </Card>
  );
}
