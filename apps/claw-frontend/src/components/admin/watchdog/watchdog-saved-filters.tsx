import { X } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  WATCHDOG_SAVED_FILTER_NAME_MAX_LENGTH,
  WATCHDOG_SAVED_FILTERS_MAX,
} from '@/constants/watchdog-saved-filter.constants';
import { useWatchdogSavedFilters } from '@/hooks/admin/use-watchdog-saved-filters';
import type { WatchdogSavedFiltersProps } from '@/types/watchdog-saved-filter.types';

/** Save the filters on screen under a name, apply one, delete one. Kept in this browser only. */
export function WatchdogSavedFilters({ kind, t }: WatchdogSavedFiltersProps): ReactElement {
  const saved = useWatchdogSavedFilters(kind);
  return (
    <details
      className="border-border rounded-md border px-3 py-2 text-sm"
      data-testid={`watchdog-saved-filters-${kind}`}
    >
      <summary className="touch:min-h-11 touch:leading-[2.75rem] cursor-pointer font-medium">
        {t('adminWatchdog.savedFilters.title')} ({saved.items.length})
      </summary>
      <div className="flex flex-col gap-2 pt-2">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            saved.save();
          }}
        >
          <Input
            name={`${kind}-saved-filter-name`}
            value={saved.name}
            maxLength={WATCHDOG_SAVED_FILTER_NAME_MAX_LENGTH}
            onChange={(event) => saved.setName(event.target.value)}
            placeholder={t('adminWatchdog.savedFilters.nameLabel')}
            aria-label={t('adminWatchdog.savedFilters.nameLabel')}
            dir="auto"
            className="min-w-0 flex-1 sm:max-w-64"
          />
          <Button type="submit" size="sm" disabled={!saved.canSave} className="touch:min-h-11">
            {t('adminWatchdog.savedFilters.save')}
          </Button>
        </form>
        {saved.items.length === 0 ? (
          <p className="text-muted-foreground">{t('adminWatchdog.savedFilters.empty')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {saved.items.map((item) => (
              <li key={item.name} className="flex max-w-full items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => saved.apply(item.name)}
                  aria-label={t('adminWatchdog.savedFilters.apply', { name: item.name })}
                  className="touch:min-h-11 min-w-0"
                >
                  <bdi className="truncate">{item.name}</bdi>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => saved.remove(item.name)}
                  aria-label={t('adminWatchdog.savedFilters.remove', { name: item.name })}
                  className="touch:min-h-11 touch:min-w-11"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {saved.isFull ? (
          <p role="status">
            {t('adminWatchdog.savedFilters.limit', { count: WATCHDOG_SAVED_FILTERS_MAX })}
          </p>
        ) : null}
        {saved.hasStorageError ? (
          <p role="alert" className="text-destructive">
            {t('adminWatchdog.savedFilters.storageFailed')}
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs">{t('adminWatchdog.savedFilters.localOnly')}</p>
      </div>
    </details>
  );
}
