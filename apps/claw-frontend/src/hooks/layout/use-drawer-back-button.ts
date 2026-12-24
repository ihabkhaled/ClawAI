import { useEffect } from 'react';

import { MEDIA_QUERY_NAV_RAIL } from '@/constants/media-query.constants';
import { SIDEBAR_DRAWER_HISTORY_KEY } from '@/constants/sidebar-drawer.constants';

/**
 * Lets the phone's Back button close the open menu instead of leaving the page. Opening adds one
 * history entry; closing any other way takes it out again. The router's own state is copied into the
 * entry, because the router reloads the page on an entry it does not recognise.
 */
export function useDrawerBackButton(isOpen: boolean, close: () => void): void {
  useEffect(() => {
    if (!isOpen || window.matchMedia(MEDIA_QUERY_NAV_RAIL).matches) {
      return;
    }

    window.history.pushState({ ...window.history.state, [SIDEBAR_DRAWER_HISTORY_KEY]: true }, '');
    window.addEventListener('popstate', close);

    return (): void => {
      window.removeEventListener('popstate', close);
      // Gone already after Back, or after a menu link replaced the entry with its page.
      if (window.history.state?.[SIDEBAR_DRAWER_HISTORY_KEY] === true) {
        window.history.back();
      }
    };
  }, [isOpen, close]);
}
