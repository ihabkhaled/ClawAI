import { useSyncExternalStore } from 'react';

import {
  readPageVisible,
  readPageVisibleOnServer,
  subscribePageVisibility,
} from '@/utilities/page-visibility.utility';

/** True while this browser tab is on screen; polling hooks stop while it is false. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribePageVisibility, readPageVisible, readPageVisibleOnServer);
}
