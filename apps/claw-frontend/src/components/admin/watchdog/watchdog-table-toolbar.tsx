import { Search, X } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogFacetFilter } from '@/components/admin/watchdog/watchdog-facet-filter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  WATCHDOG_ACKNOWLEDGED_LABEL_KEYS,
  WATCHDOG_SEARCH_MAX_LENGTH,
  WATCHDOG_SORT_LABEL_KEYS,
  WATCHDOG_TABLE_FILTER_FIELDS,
  WATCHDOG_TABLE_SORT_FIELDS,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { cn } from '@/lib/utils';
import type { WatchdogTableToolbarProps } from '@/types/watchdog-explorer.types';
import { getWatchdogFacetLabel } from '@/utilities/watchdog-explorer-format.utility';

/** Search (debounced upstream), multi-select filters with counts, a date range, touch sort chips, Clear. */
export function WatchdogTableToolbar({ view, t }: WatchdogTableToolbarProps): ReactElement {
  const { kind, state, controls, facets } = view;
  return (
    <div className="flex flex-col gap-2" role="search" data-testid={`watchdog-toolbar-${kind}`}>
      <div className="relative">
        <Search
          className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          type="search"
          name={`${kind}-search`}
          value={controls.searchText}
          maxLength={WATCHDOG_SEARCH_MAX_LENGTH}
          onChange={(event) => controls.onSearchText(event.target.value)}
          placeholder={t('adminWatchdog.explorer.table.searchPlaceholder')}
          aria-label={t('adminWatchdog.explorer.table.search')}
          aria-describedby={`${kind}-search-hint`}
          className="ps-9"
        />
      </div>
      <p id={`${kind}-search-hint`} className="text-muted-foreground text-xs">
        {t('adminWatchdog.pages.search.hint')}
      </p>
      {kind === WatchdogTableKind.ALERTS ? (
        <div
          className="flex flex-wrap items-center gap-1 text-sm"
          role="group"
          aria-label={t('adminWatchdog.pages.alerts.ackFilter')}
        >
          <span className="text-muted-foreground">{t('adminWatchdog.pages.alerts.ackFilter')}</span>
          {Object.values(WatchdogAcknowledgedFilter).map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={state.acknowledged === value ? 'default' : 'outline'}
              aria-pressed={state.acknowledged === value}
              onClick={() => controls.setAcknowledged(value)}
              className="touch:min-h-11"
            >
              {t(WATCHDOG_ACKNOWLEDGED_LABEL_KEYS[value])}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-start gap-2">
        {WATCHDOG_TABLE_FILTER_FIELDS[kind].map((field) => (
          <WatchdogFacetFilter
            key={field}
            field={field}
            values={facets[field] ?? []}
            selected={state.filters[field]}
            labelOf={(value) => getWatchdogFacetLabel(t, field, value)}
            onToggle={controls.toggleFilter}
            t={t}
          />
        ))}
        <label className="flex items-center gap-1 text-sm">
          <span className="text-muted-foreground">{t('adminWatchdog.explorer.table.from')}</span>
          <Input
            type="date"
            name={`${kind}-from`}
            value={state.from.slice(0, 10)}
            max={state.to === '' ? undefined : state.to.slice(0, 10)}
            onChange={(event) => controls.setRange({ from: event.target.value })}
            className="w-auto"
          />
        </label>
        <label className="flex items-center gap-1 text-sm">
          <span className="text-muted-foreground">{t('adminWatchdog.explorer.table.to')}</span>
          <Input
            type="date"
            name={`${kind}-to`}
            value={state.to.slice(0, 10)}
            min={state.from === '' ? undefined : state.from.slice(0, 10)}
            onChange={(event) => controls.setRange({ to: event.target.value })}
            className="w-auto"
          />
        </label>
        {controls.hasActiveFilters ? (
          <Button type="button" variant="outline" size="sm" onClick={controls.clear}>
            <X className="me-1 h-4 w-4" aria-hidden="true" />
            {t('adminWatchdog.explorer.table.clear')}
          </Button>
        ) : null}
      </div>
      <div
        className={cn(
          'items-center gap-1 text-sm',
          kind === WatchdogTableKind.ALERTS || kind === WatchdogTableKind.ACTIONS
            ? 'flex flex-wrap'
            : 'touch:flex touch:flex-wrap hidden',
        )}
        role="group"
        aria-label={t('adminWatchdog.explorer.table.sortBy')}
      >
        <span className="text-muted-foreground">{t('adminWatchdog.explorer.table.sortBy')}</span>
        {WATCHDOG_TABLE_SORT_FIELDS[kind].map((field) => (
          <Button
            key={field}
            type="button"
            size="sm"
            variant={state.sort === field ? 'default' : 'outline'}
            aria-pressed={state.sort === field}
            onClick={() => controls.setSort(field)}
          >
            {t(WATCHDOG_SORT_LABEL_KEYS[field])}
            {state.sort === field ? (
              <span className="ms-1" aria-hidden="true">
                {state.order === WatchdogSortOrder.ASC ? '↑' : '↓'}
              </span>
            ) : null}
          </Button>
        ))}
      </div>
    </div>
  );
}
