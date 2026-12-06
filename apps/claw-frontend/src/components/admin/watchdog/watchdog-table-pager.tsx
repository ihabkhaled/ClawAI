import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WATCHDOG_PAGE_SIZES } from '@/constants/watchdog-explorer.constants';
import type { WatchdogTablePagerProps } from '@/types/watchdog-explorer.types';
import { getWatchdogPageRange } from '@/utilities/watchdog-explorer-query.utility';

/** "11–20 of 134", previous/next, and the page size as a group of toggle buttons. */
export function WatchdogTablePager({ view, t }: WatchdogTablePagerProps): ReactElement {
  const { page, pageSize, total, totalPages, controls, isFetching } = view;
  const range = getWatchdogPageRange(page, pageSize, total);
  return (
    <nav
      className="flex flex-wrap items-center justify-between gap-2 text-sm"
      aria-label={t('adminWatchdog.explorer.table.pagination')}
    >
      <p aria-live="polite" data-testid="watchdog-range">
        {t('adminWatchdog.explorer.table.range', { from: range.from, to: range.to, total })}
        {isFetching ? (
          <span className="text-muted-foreground ms-2 text-xs">
            {t('adminWatchdog.explorer.table.updating')}
          </span>
        ) : null}
      </p>
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label={t('adminWatchdog.explorer.table.rowsPerPage')}
      >
        <span className="text-muted-foreground me-1">
          {t('adminWatchdog.explorer.table.rowsPerPage')}
        </span>
        {WATCHDOG_PAGE_SIZES.map((size) => (
          <Button
            key={size}
            type="button"
            size="sm"
            variant={size === pageSize ? 'default' : 'outline'}
            aria-pressed={size === pageSize}
            onClick={() => controls.setPageSize(size)}
          >
            {size}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => controls.setPage(page - 1)}
        >
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          {t('adminWatchdog.explorer.table.previous')}
        </Button>
        <span className="px-1 tabular-nums">
          {t('adminWatchdog.explorer.table.pageOf', { page, totalPages })}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page >= totalPages}
          onClick={() => controls.setPage(page + 1)}
        >
          {t('adminWatchdog.explorer.table.next')}
          <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
