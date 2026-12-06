import { Search, X } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogFacetFilter } from '@/components/admin/watchdog/watchdog-facet-filter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  WATCHDOG_SEARCH_MAX_LENGTH,
  WATCHDOG_SORT_LABEL_KEYS,
  WATCHDOG_TABLE_FILTER_FIELDS,
  WATCHDOG_TABLE_SORT_FIELDS,
} from '@/constants/watchdog-explorer.constants';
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
          className="ps-9"
        />
      </div>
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
            value={state.from}
            max={state.to === '' ? undefined : state.to}
            onChange={(event) => controls.setRange({ from: event.target.value })}
            className="w-auto"
          />
        </label>
        <label className="flex items-center gap-1 text-sm">
          <span className="text-muted-foreground">{t('adminWatchdog.explorer.table.to')}</span>
          <Input
            type="date"
            name={`${kind}-to`}
            value={state.to}
            min={state.from === '' ? undefined : state.from}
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
        className="touch:flex touch:flex-wrap hidden items-center gap-1 text-sm"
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
          </Button>
        ))}
      </div>
    </div>
  );
}
