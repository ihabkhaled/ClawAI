import { useEffect, useState } from 'react';

import { WATCHDOG_SAVED_FILTERS_MAX } from '@/constants/watchdog-saved-filter.constants';
import type { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import type {
  WatchdogSavedFilter,
  WatchdogSavedFiltersController,
} from '@/types/watchdog-saved-filter.types';
import {
  applyWatchdogFilterQuery,
  captureWatchdogFilterQuery,
  readWatchdogSavedFilters,
  writeWatchdogSavedFilters,
} from '@/utilities/watchdog-saved-filter.utility';

/** Named filters of one table, kept in this browser. Saving under an existing name replaces it. */
export function useWatchdogSavedFilters(kind: WatchdogTableKind): WatchdogSavedFiltersController {
  const url = useWatchdogUrlParams();
  const [items, setItems] = useState<WatchdogSavedFilter[]>([]);
  const [name, setName] = useState('');
  const [hasStorageError, setHasStorageError] = useState(false);
  // Read after mount: the server render has no storage.
  useEffect(() => setItems(readWatchdogSavedFilters(kind)), [kind]);

  const trimmed = name.trim();
  const isFull =
    items.length >= WATCHDOG_SAVED_FILTERS_MAX && !items.some((item) => item.name === trimmed);
  const canSave = trimmed !== '' && !isFull;
  const store = (next: WatchdogSavedFilter[]): void => {
    setItems(next);
    setHasStorageError(!writeWatchdogSavedFilters(kind, next));
  };

  return {
    items,
    name,
    setName,
    canSave,
    isFull,
    hasStorageError,
    save: () => {
      if (!canSave) {
        return;
      }
      const entry = { name: trimmed, query: captureWatchdogFilterQuery(url.params, kind) };
      store(
        items.some((item) => item.name === trimmed)
          ? items.map((item) => (item.name === trimmed ? entry : item))
          : [...items, entry],
      );
      setName('');
    },
    apply: (target) => {
      const found = items.find((item) => item.name === target);
      if (found !== undefined) {
        url.update((params) => applyWatchdogFilterQuery(params, kind, found.query));
      }
    },
    remove: (target) => store(items.filter((item) => item.name !== target)),
  };
}
