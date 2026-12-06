import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useRef } from 'react';

import type { WatchdogUrlParams } from '@/types/watchdog-explorer.types';

/**
 * The page URL is the state of the explorer, so a filtered view is shareable and survives a reload.
 * `update` merges into the newest URL (a ref, not the render's snapshot), so two changes in one tick —
 * a search commit and a page reset — never overwrite each other. It replaces the history entry: typing in
 * a filter must not fill the Back button.
 */
export function useWatchdogUrlParams(): WatchdogUrlParams {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const key = searchParams.toString();
  const latest = useRef(key);
  latest.current = key;

  const params = useMemo(() => new URLSearchParams(key), [key]);
  const update = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(latest.current);
      mutate(next);
      const query = next.toString();
      latest.current = query;
      router.replace(query === '' ? pathname : `${pathname}?${query}`, { scroll: false });
    },
    [router, pathname],
  );

  return { params, update };
}
