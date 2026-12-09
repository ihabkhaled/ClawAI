import { useCallback, useMemo } from 'react';

import type { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type { WatchdogUrlParams, WatchdogUrlState } from '@/types/watchdog-explorer.types';
import {
  parseWatchdogTableState,
  writeWatchdogTableState,
} from '@/utilities/watchdog-explorer-url.utility';

/** One table's state, read from and written to its prefixed part of the URL. */
export function useWatchdogTableUrlState(
  url: WatchdogUrlParams,
  kind: WatchdogTableKind,
): WatchdogUrlState {
  const key = url.params.toString();
  const state = useMemo(() => parseWatchdogTableState(new URLSearchParams(key), kind), [key, kind]);
  const { update } = url;
  const patch = useCallback<WatchdogUrlState['patch']>(
    (next) =>
      update((params) => {
        writeWatchdogTableState(params, kind, {
          ...parseWatchdogTableState(params, kind),
          ...next,
        });
      }),
    [update, kind],
  );
  return { state, patch };
}
