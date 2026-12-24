import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RuntimeProgressPanel } from '@/components/chat/runtime-progress';
import { StreamEventType, VisibleProgressActorType, VisibleProgressStageStatus } from '@/enums';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    locale: 'en',
    dir: 'ltr',
  }),
}));

describe('RuntimeProgressPanel', () => {
  it('renders the visible-AI-progress timeline when stages are supplied', () => {
    render(
      <RuntimeProgressPanel
        currentStageLabel="Evidence ready"
        progressStages={[
          {
            id: 'request:accepted',
            type: StreamEventType.REQUEST_ACCEPTED,
            label: 'Request accepted',
            actorType: VisibleProgressActorType.REQUEST,
            actorName: 'Claw',
            status: VisibleProgressStageStatus.COMPLETED,
            timestamp: Date.now(),
          },
          {
            id: 'research:evidence',
            type: StreamEventType.RESEARCH_COMPLETED,
            label: 'Evidence ready',
            description: 'Collected 6 evidence items using search and scrape.',
            actorType: VisibleProgressActorType.TOOL,
            actorName: 'Research workflow',
            status: VisibleProgressStageStatus.COMPLETED,
            timestamp: Date.now(),
          },
        ]}
      />,
    );

    expect(screen.getByText('chat.visibleAiProgress')).toBeInTheDocument();
    // The stages are worded from the dictionary by their id, not shown as the server's English.
    expect(screen.getAllByText('harnessStage.evidenceReadyLabel').length).toBeGreaterThan(0);
    expect(screen.getByText('harnessStage.actorResearchWorkflow')).toBeInTheDocument();
    expect(screen.queryByText('Evidence ready')).not.toBeInTheDocument();
    expect(screen.getByLabelText('chat.currentAiProgress')).toBeInTheDocument();
  });

  it('falls back to the generic thinking label when no stage / model is provided', () => {
    render(<RuntimeProgressPanel />);
    expect(screen.getByText('chat.aiThinking')).toBeInTheDocument();
  });

  it('surfaces stream errors instead of the live block', () => {
    render(<RuntimeProgressPanel streamError="boom" />);
    expect(screen.getByText('boom')).toBeInTheDocument();
    expect(screen.queryByText('chat.visibleAiProgress')).not.toBeInTheDocument();
  });

  it('renders fallback-attempt rows when supplied', () => {
    render(
      <RuntimeProgressPanel
        fallbackAttempts={[
          {
            failedProvider: 'OPENAI',
            failedModel: 'gpt-4o-mini',
            error: 'timeout',
            attempt: 1,
            totalCandidates: 2,
            nextProvider: 'ANTHROPIC',
            nextModel: 'claude-sonnet-4',
            timestamp: Date.now(),
          },
        ]}
      />,
    );
    expect(screen.getByText(/OPENAI\/gpt-4o-mini/)).toBeInTheDocument();
    expect(screen.getByText('chat.tryingFallback')).toBeInTheDocument();
  });
  // A file job (convert, merge, make a file) sends progress steps but no token stream, so the
  // Cancel button that lives in the live-stream card never showed and nobody could stop it.
  it('offers Cancel on the progress card while a file job runs without a token stream', () => {
    const onCancel = vi.fn();
    render(<RuntimeProgressPanel onCancel={onCancel} isCancelling={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'chat.stream.cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('keeps Cancel disabled while the cancel request is in flight', () => {
    render(<RuntimeProgressPanel onCancel={vi.fn()} isCancelling />);
    expect(screen.getByRole('button', { name: 'chat.stream.cancel' })).toBeDisabled();
  });

  it('shows one Cancel button, not two, when a token stream is live', () => {
    render(
      <RuntimeProgressPanel
        onCancel={vi.fn()}
        streamLive={{ content: 'partial', reasoning: '', isStreaming: true }}
      />,
    );
    expect(screen.getAllByRole('button', { name: 'chat.stream.cancel' })).toHaveLength(1);
  });

  it('has no Cancel button when the caller gives none', () => {
    render(<RuntimeProgressPanel />);
    expect(screen.queryByRole('button', { name: 'chat.stream.cancel' })).not.toBeInTheDocument();
  });
});
