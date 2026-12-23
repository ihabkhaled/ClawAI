import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WhyThisModelPanel } from '@/components/chat/why-this-model-panel';
import { MessageRole, RoutingMode } from '@/enums';
import type { ChatMessage } from '@/types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => (key === 'chat.fileCard.toolsBadge' ? 'File tools' : key),
    locale: 'en',
    dir: 'ltr',
  }),
}));
vi.mock('@/components/routing/decision-detail-drawer', () => ({
  DecisionDetailDrawer: () => null,
}));

function reply(provider: string, model: string): ChatMessage {
  return {
    id: 'm1',
    threadId: 't1',
    role: MessageRole.ASSISTANT,
    content: 'Here is photo.jpg.',
    provider,
    model,
    routingMode: RoutingMode.AUTO,
    routerModel: null,
    usedFallback: false,
    inputTokens: 0,
    outputTokens: 0,
    feedback: null,
    latencyMs: 5,
    metadata: null,
    createdAt: '2026-12-23T12:00:00.000Z',
  };
}

describe('WhyThisModelPanel names', () => {
  it('says "File tools" for a platform file reply, never CLAW / file-turn', () => {
    render(<WhyThisModelPanel message={reply('CLAW', 'file-turn')} />);
    fireEvent.click(screen.getByLabelText('whyThisModel.toggle'));

    expect(screen.getByText('File tools')).toBeInTheDocument();
    expect(screen.queryByText(/CLAW|file-turn/u)).toBeNull();
  });

  it('keeps a real provider and model as written', () => {
    render(<WhyThisModelPanel message={reply('OPENAI', 'gpt-5')} />);
    fireEvent.click(screen.getByLabelText('whyThisModel.toggle'));

    expect(screen.getByText('OPENAI / gpt-5')).toBeInTheDocument();
  });
});
