import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CompareResultCard } from '@/components/chat/compare-result-card';
import { MessageBubble } from '@/components/chat/message-bubble';
import { VirtualizedMessagesFooter } from '@/components/chat/virtualized-messages-footer';
import { MessageRole, ParallelModelStatus, RoutingMode } from '@/enums';
import type { ChatMessage, ParallelModelResponse } from '@/types';

// Interim bubbles on every surface that draws them: stored answer, live footer, Compare lane.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));
vi.mock('@/lib/markdown', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <p>{content}</p>,
}));
vi.mock('@/components/chat/plugin-prompts-host', () => ({ PluginPromptsHost: () => null }));
vi.mock('@/components/chat/runtime-progress', () => ({ RuntimeProgressPanel: () => null }));
vi.mock('@/components/chat/judge-referee-details', () => ({ JudgeRefereeDetails: () => null }));
vi.mock('@/components/chat/message-attachments', () => ({ MessageAttachments: () => null }));
vi.mock('@/components/chat/message-provenance', () => ({ MessageProvenance: () => null }));
vi.mock('@/components/chat/message-edit-action', () => ({ MessageEditAction: () => null }));
vi.mock('@/components/chat/message-save-action', () => ({ MessageSaveAction: () => null }));
vi.mock('@/components/chat/message-branch-action', () => ({ MessageBranchAction: () => null }));
vi.mock('@/components/chat/research-run-details', () => ({ ResearchRunDetails: () => null }));
vi.mock('@/components/chat/routing-transparency', () => ({ RoutingTransparency: () => null }));
vi.mock('@/components/chat/context-receipt-button', () => ({ ContextReceiptButton: () => null }));
vi.mock('@/components/chat/message-speech-action', () => ({ MessageSpeechAction: () => null }));
vi.mock('@/components/chat/message-speech-player', () => ({ MessageSpeechPlayer: () => null }));

const assistant = (metadata: ChatMessage['metadata']): ChatMessage => ({
  id: 'msg-2',
  threadId: 'thread-1',
  role: MessageRole.ASSISTANT,
  content: 'The final answer.',
  provider: 'OPENAI',
  model: 'gpt-4o',
  routingMode: RoutingMode.MANUAL_MODEL,
  routerModel: null,
  usedFallback: false,
  inputTokens: 0,
  outputTokens: 0,
  feedback: null,
  latencyMs: 10,
  metadata,
  createdAt: '2026-12-11T12:00:00.000Z',
});

const lane = (extra: Partial<ParallelModelResponse>): ParallelModelResponse => ({
  provider: 'GROK',
  model: 'grok-4',
  content: 'The final answer.',
  latencyMs: 10,
  inputTokens: 1,
  outputTokens: 1,
  status: ParallelModelStatus.COMPLETED,
  errorMessage: null,
  ...extra,
});

const shownSegments = (): (string | null)[] =>
  screen.queryAllByTestId('answer-segment').map((bubble) => bubble.textContent);

const footer = (isWaitingForResponse: boolean): React.ReactElement => (
  <VirtualizedMessagesFooter
    conversationId="thread-1"
    isWaitingForResponse={isWaitingForResponse}
    fallbackAttempts={[]}
    streamError="stopped"
    limitNotice={null}
    progressStages={[]}
    currentStageLabel={null}
    answerSegments={[{ index: 0, text: 'Let me look that up.' }]}
  />
);

describe('interim answer bubbles', () => {
  it('shows a stored answer its bubbles in order, before and outside the quotable answer', () => {
    const { container } = render(
      <MessageBubble message={assistant({ answerSegments: ['First step.', 'Second step.'] })} />,
    );

    expect(shownSegments()).toEqual(['First step.', 'Second step.']);
    const answer = container.querySelector('[data-quote-source-id="msg-2"]');
    expect(answer).toHaveTextContent('The final answer.');
    expect(answer).not.toHaveTextContent('First step.');
    const lastBubble = screen.getByText('Second step.');
    expect(
      lastBubble.compareDocumentPosition(screen.getByText('The final answer.')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([null, {}, { answerSegments: 'not a list' }])(
    'shows an older or malformed message (%o) as one bubble',
    (metadata) => {
      render(<MessageBubble message={assistant(metadata)} />);

      expect(shownSegments()).toEqual([]);
      expect(screen.getByText('The final answer.')).toBeInTheDocument();
    },
  );

  it('shows live bubbles only while the turn is running', () => {
    const { rerender } = render(footer(true));
    expect(shownSegments()).toEqual(['Let me look that up.']);

    rerender(footer(false));
    expect(shownSegments()).toEqual([]);
  });

  it.each([
    ['the lane result', lane({ answerSegments: ['Checking.'] })],
    ['the stored lane message', lane({ message: assistant({ answerSegments: ['Checking.'] }) })],
  ])('shows a Compare lane its bubbles from %s', (_source, response) => {
    render(
      <CompareResultCard response={response} isFastest={false} isBest={false} t={(key) => key} />,
    );

    expect(shownSegments()).toEqual(['Checking.']);
  });
});
