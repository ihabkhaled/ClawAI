import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MessageBubble } from '@/components/chat/message-bubble';
import { VIDEO_PROJECT_PLANNED_LINES } from '@/constants/video-project-planned-lines.constants';
import { MessageRole, RoutingMode } from '@/enums';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { ChatMessage } from '@/types';

vi.mock('@/components/chat/media-generation-cards', () => ({ MediaGenerationCards: () => null }));
vi.mock('@/components/chat/judge-referee-details', () => ({ JudgeRefereeDetails: () => null }));
vi.mock('@/components/chat/message-provenance', () => ({ MessageProvenance: () => null }));
vi.mock('@/components/chat/message-save-action', () => ({ MessageSaveAction: () => null }));
vi.mock('@/components/chat/message-branch-action', () => ({ MessageBranchAction: () => null }));
vi.mock('@/components/chat/research-run-details', () => ({ ResearchRunDetails: () => null }));
vi.mock('@/components/chat/routing-transparency', () => ({ RoutingTransparency: () => null }));
vi.mock('@/components/chat/context-receipt-button', () => ({ ContextReceiptButton: () => null }));
vi.mock('@/components/chat/message-speech-action', () => ({ MessageSpeechAction: () => null }));
vi.mock('@/components/chat/message-speech-player', () => ({
  MessageSpeechPlayer: ({ isRequested }: { isRequested?: boolean }) =>
    isRequested === true ? <div data-testid="speech-requested" /> : null,
}));
vi.mock('@/lib/markdown', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div>{content}</div>,
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

const PLANNED = 'Your video is planned. Check the card below.';

function bubble(content: string, metadata: Record<string, unknown>, status?: string): void {
  const client = new QueryClient();
  if (status !== undefined) {
    client.setQueryData(queryKeys.videoProjects.detail('vp-1'), {
      id: 'vp-1',
      status,
      steps: [],
      shots: [],
    });
  }
  const message = {
    id: 'm1',
    threadId: 't1',
    role: MessageRole.ASSISTANT,
    content,
    metadata,
    routingMode: RoutingMode.AUTO,
    createdAt: '2026-12-24T00:00:00.000Z',
  } as unknown as ChatMessage;
  render(
    <QueryClientProvider client={client}>
      <MessageBubble message={message} />
    </QueryClientProvider>,
  );
}

const video = { mediaGenerations: [{ kind: 'videoProject', id: 'vp-1', prompt: '' }] };

describe('MessageBubble: a finished video and a requested voice', () => {
  it.each(['completed', 'failed', 'stopped'])('drops the planned line once %s', (status) => {
    bubble(PLANNED, video, status);
    expect(screen.queryByText(PLANNED)).toBeNull();
  });

  it.each([undefined, 'running', 'queued', 'draft'])('keeps it while %s', (status) => {
    bubble(PLANNED, video, status);
    expect(screen.getByText(PLANNED)).toBeTruthy();
  });

  it('keeps any other text of a finished video reply', () => {
    bubble('Here is what I will film.', video, 'completed');
    expect(screen.getByText('Here is what I will film.')).toBeTruthy();
  });

  it('asks for the player at once only when a voice was asked for', () => {
    bubble('Hello', { turnIntent: { kind: 'AUDIO_SPEECH' } });
    expect(screen.getByTestId('speech-requested')).toBeTruthy();
  });

  it('leaves an ordinary reply without a player', () => {
    bubble('Hello', { turnIntent: { kind: 'TEXT' } });
    expect(screen.queryByTestId('speech-requested')).toBeNull();
  });

  it('copies the planned lines of chat-service exactly', () => {
    const source = readFileSync(
      join(
        process.cwd(),
        '../claw-chat-service/src/modules/video-director/constants/video-project-replies.constants.ts',
      ),
      'utf8',
    );
    expect(VIDEO_PROJECT_PLANNED_LINES.size).toBe(13);
    for (const line of VIDEO_PROJECT_PLANNED_LINES) {
      expect(source).toContain(line);
    }
  });
});
