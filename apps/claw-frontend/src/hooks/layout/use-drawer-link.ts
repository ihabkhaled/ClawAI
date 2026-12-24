import type { MouseEvent } from 'react';
import { useCallback } from 'react';

import { MEDIA_QUERY_NAV_RAIL } from '@/constants/media-query.constants';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { useSidebarStore } from '@/stores/sidebar.store';
import type { UseDrawerLinkReturn } from '@/types';

/**
 * How a menu link behaves while the menu is an open drawer. The drawer owns a history entry, so the
 * link replaces that entry instead of leaving a dead Back press behind. A link to the page already on
 * screen only closes the drawer: the path does not change, so nothing else would close it.
 */
export function useDrawerLink(href: string): UseDrawerLinkReturn {
  const isOpen = useSidebarStore((state) => state.isOpen);
  const close = useSidebarStore((state) => state.close);
  const pathname = useAppPathname();
  const isDrawerOpen = isOpen && !window.matchMedia(MEDIA_QUERY_NAV_RAIL).matches;

  const onClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>): void => {
      if (isDrawerOpen && pathname === href) {
        event.preventDefault();
        close();
      }
    },
    [close, href, isDrawerOpen, pathname],
  );

  return { replace: isDrawerOpen, onClick };
}
