import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChatThreadShell } from '@/components/chat/chat-thread-shell';
import type { ChatThreadShellProps } from '@/types';

vi.mock('@/components/chat/message-composer', () => ({
  MessageComposer: () => <div data-testid="composer" />,
}));

describe('ChatThreadShell for a chat that is gone', () => {
  it('says so, offers the way back, and shows no composer', () => {
    const props = {
      isLoadingPlaceholder: false,
      isThreadMissing: true,
      threadMissingTitle: 'Chat not found',
      threadMissingDescription: 'It was deleted.',
      backToThreadsHref: '/chat',
      backToThreadsLabel: 'Back to threads',
    } as unknown as ChatThreadShellProps;
    render(<ChatThreadShell {...props} />);

    expect(screen.getByText('Chat not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to threads' })).toHaveAttribute('href', '/chat');
    expect(screen.queryByTestId('composer')).not.toBeInTheDocument();
  });
});
