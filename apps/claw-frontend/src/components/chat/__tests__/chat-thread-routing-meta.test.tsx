import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChatThreadRoutingMeta } from '@/components/chat/chat-thread-routing-meta';
import { RoutingMode } from '@/enums';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => `t:${key}` }) }));

describe('ChatThreadRoutingMeta', () => {
  it('shows the routing mode in words, never the stored code', () => {
    render(
      <ChatThreadRoutingMeta
        routingMode={RoutingMode.MANUAL_MODEL}
        lastProvider={null}
        lastModel={null}
      />,
    );

    expect(screen.getByTestId('chat-thread-routing-mode')).toHaveTextContent(
      't:codeLabels.routingModes.MANUAL_MODEL',
      { normalizeWhitespace: false },
    );
  });

  it('keeps the mode on one line and lets only the model name shorten', () => {
    render(
      <ChatThreadRoutingMeta
        routingMode={RoutingMode.AUTO}
        lastProvider="openai"
        lastModel="a-long-model-name"
      />,
    );

    // Plain `truncate` wraps anywhere on a touch screen (globals.css): "AUTO" read "AU / TO".
    expect(screen.getByTestId('chat-thread-routing-mode')).toHaveClass(
      'shrink-0',
      'whitespace-nowrap',
    );
    expect(screen.getByText('a-long-model-name').closest('span')).toHaveClass(
      'truncate-fixed',
      'min-w-0',
    );
  });

  it('says "File tools" beside the title for a platform-written reply, never "file-turn"', () => {
    render(
      <ChatThreadRoutingMeta
        routingMode={RoutingMode.AUTO}
        lastProvider="CLAW"
        lastModel="file-turn"
      />,
    );

    expect(screen.getByText('t:chat.fileCard.toolsBadge')).toBeInTheDocument();
    expect(screen.queryByText('file-turn')).not.toBeInTheDocument();
  });

  it('keeps a real model name', () => {
    render(
      <ChatThreadRoutingMeta
        routingMode={RoutingMode.AUTO}
        lastProvider="openai"
        lastModel="gpt-4o-mini"
      />,
    );

    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument();
  });
});
