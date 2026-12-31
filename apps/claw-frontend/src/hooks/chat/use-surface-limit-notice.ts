import { useEffect } from 'react';

import { useSurfaceLimitNoticeStore } from '@/stores/surface-limit-notice.store';
import type { ChatLimitNotice } from '@/types/chat-limit-notice.types';

/**
 * The limit refusal to show on a Compare or lab page. It stays until the next send starts, as in a thread, and
 * is dropped when the page is left so it never follows the user to another lab.
 */
export function useSurfaceLimitNotice(isSending: boolean): ChatLimitNotice | null {
  const notice = useSurfaceLimitNoticeStore((state) => state.notice);
  const setNotice = useSurfaceLimitNoticeStore((state) => state.setNotice);

  useEffect(() => {
    if (isSending) {
      setNotice(null);
    }
  }, [isSending, setNotice]);

  useEffect(
    () => (): void => {
      setNotice(null);
    },
    [setNotice],
  );

  return notice;
}
