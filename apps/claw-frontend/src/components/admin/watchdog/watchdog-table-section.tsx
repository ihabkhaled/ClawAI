import { AlertTriangle, SearchX } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogExportControls } from '@/components/admin/watchdog/watchdog-export-controls';
import { WatchdogTablePager } from '@/components/admin/watchdog/watchdog-table-pager';
import { WatchdogTableToolbar } from '@/components/admin/watchdog/watchdog-table-toolbar';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_EVENT_EXPORT_FORMATS,
  WATCHDOG_TABLE_EXPORT_FORMATS,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type { WatchdogTableSectionProps } from '@/types/watchdog-explorer.types';

/**
 * Toolbar + loading / error / empty / table + pager, shared by every watchdog list. While a new page
 * loads the previous rows stay (`isFetching`, not `isLoading`) so paging never flashes.
 */
export function WatchdogTableSection({
  title,
  description,
  view,
  t,
  children,
  loadingLabel,
  failedTitle,
  emptyTitle,
  emptyDescription,
}: WatchdogTableSectionProps): ReactElement {
  let body: ReactElement;
  if (view.isLoading) {
    body = <LoadingSpinner label={loadingLabel ?? t('adminWatchdog.explorer.table.loading')} />;
  } else if (view.isError && view.rows.length === 0) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={
          view.error === null
            ? (failedTitle ?? t('adminWatchdog.explorer.table.failed'))
            : t(view.error.messageKey)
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
        title={
          view.controls.hasActiveFilters
            ? t('adminWatchdog.explorer.table.emptyFiltered')
            : (emptyTitle ?? t('adminWatchdog.explorer.table.empty'))
        }
        description={view.controls.hasActiveFilters ? undefined : emptyDescription}
      />
    );
  } else {
    // A wide table scrolls here; without this the last column is cut off on a narrow window.
    body = (
      <div aria-busy={view.isFetching} className="overflow-x-auto">
        {children}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid={`watchdog-table-${view.kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description === undefined ? null : (
            <p className="text-muted-foreground text-sm">{description}</p>
          )}
        </div>
        <WatchdogExportControls
          exporter={view.exporter}
          formats={
            view.kind === WatchdogTableKind.EVENTS
              ? WATCHDOG_EVENT_EXPORT_FORMATS
              : WATCHDOG_TABLE_EXPORT_FORMATS
          }
          t={t}
        />
      </div>
      <WatchdogTableToolbar view={view} t={t} />
      {body}
      <WatchdogTablePager view={view} t={t} />
    </div>
  );
}
