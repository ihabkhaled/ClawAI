import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginPromptsHost } from '@/components/chat/plugin-prompts-host';
import { PluginConsentStatus } from '@/enums/plugin-consent-card.enum';
import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import type { PluginConsentRequestView } from '@/types/plugin-consent-card.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}:${Object.values(params).join(',')}`,
  }),
}));

const { listConsent, listConnect } = vi.hoisted(() => ({
  listConsent: vi.fn(),
  listConnect: vi.fn(),
}));
vi.mock('@/repositories/plugins/plugin-consent-requests.repository', () => ({
  pluginConsentRequestsRepository: { listPending: listConsent, decide: vi.fn() },
}));
vi.mock('@/repositories/plugins/plugin-connect-requests.repository', () => ({
  pluginConnectRequestsRepository: {
    listPending: listConnect,
    decide: vi.fn(),
    timing: vi.fn().mockResolvedValue({
      pollFastMs: 2000,
      pollSlowMs: 5000,
      pollFastWindowMs: 180_000,
      pollMaxMs: 660_000,
      lingerMs: 4000,
      closeDelayMs: 1500,
    }),
  },
}));

function waiting(id: string, conversationId: string, toolTitle: string): PluginConsentRequestView {
  return {
    id,
    pluginSlug: 'notes',
    pluginName: 'Notes',
    toolName: 'create_note',
    toolTitle,
    riskLevel: PluginRiskLevel.Write,
    conversationId,
    messageId: null,
    argsPreview: '{}',
    reason: 'REQUIRED_FIRST_USE',
    status: PluginConsentStatus.Pending,
    choice: null,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 90_000).toISOString(),
    decidedAt: null,
    options: { allowChat: true, always: true },
  };
}

/** The same user's two chats, each with a question waiting; filtered the way the server filters. */
const ALL = [
  waiting('a', 'thread-1', 'Ask of chat one'),
  waiting('b', 'thread-2', 'Ask of chat two'),
];

function mount(conversationId: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (id: string | null): React.ReactElement => (
    <QueryClientProvider client={client}>
      <PluginPromptsHost conversationId={id} />
    </QueryClientProvider>
  );
  const view = render(tree(conversationId));
  return { ...view, switchTo: (id: string | null) => view.rerender(tree(id)) };
}

describe('PluginPromptsHost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listConsent.mockImplementation((conversationId?: string) =>
      Promise.resolve(
        ALL.filter((one) => conversationId === undefined || one.conversationId === conversationId),
      ),
    );
    listConnect.mockResolvedValue([]);
  });

  it('shows only the pending approval cards of its own conversation', async () => {
    mount('thread-1');
    expect(await screen.findByText(/Ask of chat one/)).toBeInTheDocument();
    expect(screen.queryByText(/Ask of chat two/)).not.toBeInTheDocument();
    expect(listConsent).toHaveBeenCalledWith('thread-1');
    await waitFor(() => expect(listConnect).toHaveBeenCalledWith('thread-1'));
  });

  it('switching chats drops the old chat cards and asks for the new one', async () => {
    const view = mount('thread-1');
    await screen.findByText(/Ask of chat one/);
    view.switchTo('thread-2');
    expect(await screen.findByText(/Ask of chat two/)).toBeInTheDocument();
    expect(screen.queryByText(/Ask of chat one/)).not.toBeInTheDocument();
  });

  it('asks nothing and shows nothing while the run has no conversation yet', () => {
    const { container } = mount(null);
    expect(container).toBeEmptyDOMElement();
    expect(listConsent).not.toHaveBeenCalled();
    expect(listConnect).not.toHaveBeenCalled();
  });
});
