import { AlertTriangle, SearchX } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogTablePager } from '@/components/admin/watchdog/watchdog-table-pager';
import { WatchdogTableToolbar } from '@/components/admin/watchdog/watchdog-table-toolbar';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import type { WatchdogTableSectionProps } from '@/types/watchdog-explorer.types';

/**
 * Toolbar + loading / error / empty / table + pager, shared by both explorer tables. While a new page
 * loads the previous rows stay (`isFetching`, not `isLoading`) so paging never flashes.
 */
export function WatchdogTableSection({
  title,
  description,
  view,
  t,
  children,
}: WatchdogTableSectionProps): ReactElement {
  let body: ReactElement;
  if (view.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.explorer.table.loading')} />;
  } else if (view.isError && view.rows.length === 0) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={
          view.error === null ? t('adminWatchdog.explorer.table.failed') : t(view.error.messageKey)
        }
        description={
          view.error === null
            ? undefined
            : t('adminWatchdog.errors.detail', { detail: view.error.detail })
        }
        action={
          <Button variant="outline" onClick={view.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (view.rows.length === 0) {
    body = (
      <EmptyState
        icon={SearchX}
        title={t(
          view.controls.hasActiveFilters
            ? 'adminWatchdog.explorer.table.emptyFiltered'
            : 'adminWatchdog.explorer.table.empty',
        )}
      />
    );
  } else {
    body = <div aria-busy={view.isFetching}>{children}</div>;
  }
  return (
    <div className="flex flex-col gap-3" data-testid={`watchdog-table-${view.kind}`}>
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {description === undefined ? null : (
          <p className="text-muted-foreground text-sm">{description}</p>
        )}
      </div>
      <WatchdogTableToolbar view={view} t={t} />
      {body}
      <WatchdogTablePager view={view} t={t} />
    </div>
  );
}
