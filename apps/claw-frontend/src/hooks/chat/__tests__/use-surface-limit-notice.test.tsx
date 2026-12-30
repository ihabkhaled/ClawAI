import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useSurfaceLimitNotice } from '@/hooks/chat/use-surface-limit-notice';
import { useSurfaceLimitNoticeStore } from '@/stores/surface-limit-notice.store';
import type { ChatLimitNotice } from '@/types/chat-limit-notice.types';
import { resolveChatLimitNoticeFromCode } from '@/utilities/chat-limit-notice.utility';

const notice = resolveChatLimitNoticeFromCode('QUOTA_DAILY_EXCEEDED') as ChatLimitNotice;

describe('useSurfaceLimitNotice', () => {
  beforeEach(() => useSurfaceLimitNoticeStore.getState().setNotice(null));

  it('shows the refusal, and drops it when the next send starts', () => {
    const view = renderHook(({ isSending }) => useSurfaceLimitNotice(isSending), {
      initialProps: { isSending: false },
    });
    act(() => useSurfaceLimitNoticeStore.getState().setNotice(notice));
    expect(view.result.current).toBe(notice);

    view.rerender({ isSending: true });

    expect(view.result.current).toBeNull();
  });

  it('does not follow the user to another page', () => {
    const view = renderHook(() => useSurfaceLimitNotice(false));
    act(() => useSurfaceLimitNoticeStore.getState().setNotice(notice));

    view.unmount();

    expect(useSurfaceLimitNoticeStore.getState().notice).toBeNull();
  });
});
