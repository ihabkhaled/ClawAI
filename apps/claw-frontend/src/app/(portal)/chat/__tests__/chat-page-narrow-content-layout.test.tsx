import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ChatPage from '@/app/(portal)/chat/page';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/chat/use-chat-page', () => ({
  useChatPage: () => ({
    allThreads: [],
    isLoading: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    fetchNextPage: vi.fn(),
    search: '',
    setSearch: vi.fn(),
    activeTab: 'ALL',
    setActiveTab: vi.fn(),
    handleNewChat: vi.fn(),
    handleSuggestedPrompt: vi.fn(),
    isCreating: false,
    handlePin: vi.fn(),
    handleArchive: vi.fn(),
    isPinPending: false,
    isArchivePending: false,
  }),
}));
vi.mock('@/components/chat/grouped-thread-list', () => ({
  GroupedThreadList: () => <div data-testid="thread-list" />,
}));

/**
 * Beside the 256px sidebar a 768px tablet gives the page ~460px, which cannot hold a 320px list and
 * a second pane. The split follows the width of the page's own block, never the window.
 */
describe('chat list page on a narrow content area', () => {
  const panes = (): { split: HTMLElement; list: HTMLElement; starter: HTMLElement } => {
    render(<ChatPage />);
    const list = screen.getByTestId('thread-list').closest('[data-tour="chat-list-items"]');
    const column = list?.parentElement;
    const split = column?.parentElement;
    const starter = split?.lastElementChild;
    if (!column || !split || !(starter instanceof HTMLElement)) {
      throw new Error('chat page layout not found');
    }
    expect(starter).toContainElement(screen.getByText('chat.selectOrStartTitle'));
    return { split, list: column, starter };
  };

  it('splits into two panes by the container width, not the viewport', () => {
    const { split, list, starter } = panes();

    expect(split.parentElement).toHaveClass('@container');
    expect(split).toHaveClass('@2xl:flex-row');
    expect(list).toHaveClass('@2xl:w-80', '@2xl:flex-none');
    expect(starter).toHaveClass('hidden', '@2xl:flex');
    for (const element of [split, list, starter]) {
      expect(element.className).not.toMatch(/(^|\s)md:(flex|flex-row|w-80|flex-none)(\s|$)/);
    }
  });

  it('lets the second pane shrink instead of pushing off the screen', () => {
    expect(panes().starter).toHaveClass('min-w-0', 'flex-1');
  });
});
