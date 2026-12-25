import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { VirtualizedMessagesFooter } from '@/components/chat/virtualized-messages-footer';
import { VisibleProgressStageStatus } from '@/enums';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { StreamEventType } from '@/enums/stream-event-type.enum';
import type { VisibleProgressStage } from '@/types/chat.types';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

vi.mock('@/components/chat/plugin-prompts-host', () => ({
  PluginPromptsHost: ({ conversationId }: { conversationId: string | null }) => (
    <div data-testid="plugin-prompts-host" data-conversation={conversationId ?? ''} />
  ),
}));
vi.mock('@/components/chat/runtime-progress', () => ({
  RuntimeProgressPanel: ({ streamError }: { streamError?: string | null }) => (
    <div data-testid="runtime-progress-panel">{streamError}</div>
  ),
}));

describe('VirtualizedMessagesFooter', () => {
  it('asks only for the questions of the thread on screen', () => {
    render(
      <VirtualizedMessagesFooter
        conversationId="thread-7"
        isWaitingForResponse
        fallbackAttempts={[]}
        streamError={null}
        limitNotice={null}
        progressStages={[]}
        currentStageLabel={null}
      />,
    );
    expect(screen.getByTestId('plugin-prompts-host')).toHaveAttribute(
      'data-conversation',
      'thread-7',
    );
  });

  it('renders the runtime progress panel when waiting for a response', () => {
    render(
      <VirtualizedMessagesFooter
        conversationId="thread-1"
        isWaitingForResponse
        fallbackAttempts={[]}
        streamError={null}
        limitNotice={null}
        progressStages={[]}
        currentStageLabel={null}
      />,
    );
    expect(screen.getByTestId('runtime-progress-panel')).toBeInTheDocument();
  });

  it('renders nothing when not waiting for a response', () => {
    const { container } = render(
      <VirtualizedMessagesFooter
        conversationId="thread-1"
        isWaitingForResponse={false}
        fallbackAttempts={[]}
        streamError={null}
        limitNotice={null}
        progressStages={[]}
        currentStageLabel={null}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps a send error visible after the waiting state stops', () => {
    render(
      <VirtualizedMessagesFooter
        conversationId="thread-1"
        isWaitingForResponse={false}
        fallbackAttempts={[]}
        streamError="Your trial ended"
        limitNotice={null}
        progressStages={[]}
        currentStageLabel={null}
      />,
    );
    expect(screen.getByText('Your trial ended')).toBeInTheDocument();
  });

  // The live half of the work log: crawl, search and back-to-the-AI lines as
  // they happen, above the progress panel.
  it('shows the live work log while a turn is running', () => {
    render(
      <VirtualizedMessagesFooter
        conversationId="thread-1"
        isWaitingForResponse
        fallbackAttempts={[]}
        streamError={null}
        limitNotice={null}
        progressStages={[]}
        currentStageLabel={null}
        narration={[{ id: 'n1', kind: NarrationKind.BACK_TO_AI, at: '2026-09-19T10:00:00.000Z' }]}
      />,
    );
    expect(screen.getByTestId('narration-log')).toHaveAttribute('open');
    expect(screen.getByText('narration.backToAi')).toBeInTheDocument();
  });

  // "I can answer directly" is the research planner's line. It is wrong for a turn that reads and makes a file.
  describe('a file turn', () => {
    const planned = {
      id: 'n1',
      kind: NarrationKind.PLANNED,
      text: 'I can answer directly',
      at: '2026-09-19T10:00:00.000Z',
    };
    const backToAi = { id: 'n2', kind: NarrationKind.BACK_TO_AI, at: '2026-09-19T10:00:01.000Z' };
    const fileStage = {
      id: 'file-turn:read',
      type: StreamEventType.RESPONSE_STREAMING,
      label: 'Reading your file',
      status: VisibleProgressStageStatus.ACTIVE,
      timestamp: 1,
    };

    function footer(progressStages: VisibleProgressStage[]) {
      return (
        <VirtualizedMessagesFooter
          conversationId="thread-1"
          isWaitingForResponse
          fallbackAttempts={[]}
          streamError={null}
          limitNotice={null}
          progressStages={progressStages}
          currentStageLabel={null}
          narration={[planned, backToAi]}
        />
      );
    }

    it('hides the planner line once a file step exists, and keeps the other lines', () => {
      render(footer([fileStage]));
      expect(screen.queryByText('I can answer directly')).not.toBeInTheDocument();
      expect(screen.getByText('narration.backToAi')).toBeInTheDocument();
    });

    it('hides the whole log when the planner line was the only one', () => {
      render(
        <VirtualizedMessagesFooter
          conversationId="thread-1"
          isWaitingForResponse
          fallbackAttempts={[]}
          streamError={null}
          limitNotice={null}
          progressStages={[fileStage]}
          currentStageLabel={null}
          narration={[planned]}
        />,
      );
      expect(screen.queryByTestId('narration-log')).not.toBeInTheDocument();
    });

    it('still shows the planner line before any file step, and on any other turn', () => {
      render(footer([]));
      expect(screen.getByText('I can answer directly')).toBeInTheDocument();
    });
  });
});
