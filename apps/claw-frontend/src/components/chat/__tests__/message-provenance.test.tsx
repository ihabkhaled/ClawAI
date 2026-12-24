import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MessageProvenance } from '@/components/chat/message-provenance';
import { MessageRole, RoutingMode } from '@/enums';
import type { ChatMessage } from '@/types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    locale: 'en',
    dir: 'ltr',
  }),
}));

describe('MessageProvenance', () => {
  it('renders route metadata even when provider and token fields are empty', () => {
    const message: ChatMessage = {
      id: 'msg-1',
      threadId: 'thread-1',
      role: MessageRole.ASSISTANT,
      content: 'Here is the result.',
      provider: null,
      model: null,
      routingMode: RoutingMode.AUTO,
      routerModel: null,
      usedFallback: false,
      inputTokens: null,
      outputTokens: null,
      feedback: null,
      latencyMs: null,
      metadata: {
        progressSummary: [
          {
            label: 'Request accepted',
            description: 'Queued successfully.',
            actorName: 'Claw',
            status: 'completed',
          },
        ],
        routeRoadmap: {
          routerModel: 'qwen3:1.7b',
          research: {
            workflow: 'SEARCH_FETCH_EXTRACT',
            toolsUsed: ['web_search', 'web_fetch'],
            itemCount: 3,
            warningCount: 1,
          },
          finalProvider: 'local-ollama',
          finalModel: 'glm-5.1:cloud',
          steps: [
            {
              stage: 'router',
              provider: 'local-ollama',
              model: 'qwen3:1.7b',
            },
            {
              stage: 'research',
              provider: 'research-service',
              model: 'SEARCH_FETCH_EXTRACT',
              displayName: 'Research workflow',
            },
            {
              stage: 'execution',
              provider: 'local-ollama',
              model: 'glm-5.1:cloud',
            },
          ],
        },
      },
      createdAt: '2026-04-21T12:00:00.000Z',
    };

    render(<MessageProvenance message={message} />);

    fireEvent.click(screen.getByLabelText('chat.toggleProvenance'));

    expect(screen.getByText('codeLabels.messageDetails.routerModel:')).toBeInTheDocument();
    expect(screen.getByText('qwen3:1.7b')).toBeInTheDocument();
    expect(screen.getByText('codeLabels.messageDetails.routePath:')).toBeInTheDocument();
    expect(
      screen.getByText(
        'codeLabels.messageDetails.stages.router: local-ollama/qwen3:1.7b -> codeLabels.messageDetails.stages.research: research-service/Research workflow -> codeLabels.messageDetails.stages.execution: local-ollama/glm-5.1:cloud',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('researchNotice.provenance.label:')).toBeInTheDocument();
    expect(
      screen.getByText(
        'research.runs.workflows.SEARCH_FETCH_EXTRACT • researchNotice.provenance.items • researchNotice.tools.webSearch and researchNotice.tools.pageRead • researchNotice.provenance.warnings',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('codeLabels.messageDetails.progressSummary:')).toBeInTheDocument();
    expect(screen.getByText('Queued successfully.')).toBeInTheDocument();
  });

  it('names a platform file reply "File tools" in the provider row, with no model row and no raw names', () => {
    const message: ChatMessage = {
      id: 'msg-2',
      threadId: 'thread-1',
      role: MessageRole.ASSISTANT,
      content: 'Here is photo.jpg.',
      provider: 'CLAW',
      model: 'file-turn',
      routingMode: RoutingMode.AUTO,
      routerModel: null,
      usedFallback: false,
      inputTokens: 0,
      outputTokens: 0,
      feedback: null,
      latencyMs: 12,
      metadata: {
        routeRoadmap: {
          steps: [{ stage: 'execution', provider: 'CLAW', model: 'file-turn' }],
        },
      },
      createdAt: '2026-12-23T12:00:00.000Z',
    };

    render(<MessageProvenance message={message} />);
    fireEvent.click(screen.getByLabelText('chat.toggleProvenance'));

    expect(screen.getAllByText(/chat\.fileCard\.toolsBadge/u).length).toBeGreaterThan(0);
    expect(screen.queryByText('chat.provenanceModel:')).toBeNull();
    expect(screen.queryByText(/CLAW|file-turn/u)).toBeNull();
  });
});
