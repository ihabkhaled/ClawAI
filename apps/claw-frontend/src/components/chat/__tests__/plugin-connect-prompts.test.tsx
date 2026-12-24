import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginConnectPrompts } from '@/components/chat/plugin-connect-prompts';
import { PluginAuthKind } from '@/enums/plugin-auth-kind.enum';
import {
  PluginConnectChoice,
  PluginConnectNextStep,
  PluginConnectStatus,
} from '@/enums/plugin-connect-request.enum';
import type { PluginConnectRequestView } from '@/types/plugin-connect.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}:${Object.values(params).join(',')}`,
  }),
}));

const { listPending, decide, timing } = vi.hoisted(() => ({
  listPending: vi.fn(),
  decide: vi.fn(),
  timing: vi.fn(),
}));
vi.mock('@/repositories/plugins/plugin-connect-requests.repository', () => ({
  pluginConnectRequestsRepository: { listPending, decide, timing },
}));

/** What the server hands over (the seeded connections.* timings). */
const TIMING = {
  pollFastMs: 2000,
  pollSlowMs: 5000,
  pollFastWindowMs: 180_000,
  pollMaxMs: 660_000,
  lingerMs: 4000,
  closeDelayMs: 1500,
};

function request(overrides: Partial<PluginConnectRequestView> = {}): PluginConnectRequestView {
  return {
    id: 'req-1',
    slug: 'github',
    name: 'GitHub',
    iconKey: 'github',
    authKind: PluginAuthKind.OAuth2Pkce,
    reason: 'NEEDS_ACCOUNT',
    status: PluginConnectStatus.Pending,
    conversationId: 'thread-1',
    messageId: null,
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    options: { notNow: true, neverSuggest: true },
    ...overrides,
  };
}

function fakeTab() {
  return {
    closed: false,
    opener: {},
    close: vi.fn(),
    location: { replace: vi.fn() },
  };
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PluginConnectPrompts conversationId="thread-1" />
    </QueryClientProvider>,
  );
}

describe('PluginConnectPrompts', () => {
  let tab: ReturnType<typeof fakeTab>;
  let openSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    timing.mockResolvedValue(TIMING);
    tab = fakeTab();
    openSpy = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  });

  afterEach(() => {
    openSpy.mockRestore();
  });

  it('draws nothing when nothing is waiting, and asks only for its own conversation', async () => {
    listPending.mockResolvedValue([]);
    const { container } = mount();
    await waitFor(() => expect(listPending).toHaveBeenCalledWith('thread-1'));
    expect(container).toBeEmptyDOMElement();
  });

  it('asks nothing on a guess before the server has handed over the timings', async () => {
    timing.mockReturnValue(new Promise(() => undefined));
    listPending.mockResolvedValue([]);
    mount();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(listPending).not.toHaveBeenCalled();
  });

  it('asks again at the admin cadence and stops after the admin longest wait', async () => {
    timing.mockResolvedValue({ ...TIMING, pollFastMs: 40, pollSlowMs: 40, pollMaxMs: 300 });
    listPending.mockResolvedValue([]);
    mount();
    await waitFor(() => expect(listPending.mock.calls.length).toBeGreaterThanOrEqual(3));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const settled = listPending.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(listPending.mock.calls.length).toBe(settled);
  });

  it('draws nothing when plugin-service is down', async () => {
    listPending.mockRejectedValue(new Error('down'));
    const { container } = mount();
    await waitFor(() => expect(listPending).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('reload: a waiting request comes back as a card with the three answers', async () => {
    listPending.mockResolvedValue([request()]);
    mount();
    const card = await screen.findByTestId('plugin-connect-card');
    expect(card).toHaveAttribute('data-phase', 'ask');
    expect(card).toHaveTextContent('pluginConnect.card.title:GitHub');
    expect(screen.getByRole('button', { name: /pluginConnect.card.connect/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'pluginConnect.card.notNow' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /pluginConnect.card.neverSuggest/ }),
    ).toBeInTheDocument();
  });

  it('never draws a request that is not pending or is past its deadline', async () => {
    listPending.mockResolvedValue([
      request({ id: 'a', status: PluginConnectStatus.Expired }),
      request({ id: 'b', status: PluginConnectStatus.Declined }),
      request({ id: 'c', expiresAt: new Date(Date.now() - 1000).toISOString() }),
    ]);
    const { container } = mount();
    await waitFor(() => expect(listPending).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('Connect opens the tab inside the click, then sends it to the provider and waits', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockResolvedValue({
      state: PluginConnectStatus.Pending,
      nextStep: PluginConnectNextStep.SignIn,
      authorizeUrl: 'https://github.com/login/oauth/authorize?state=x',
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /pluginConnect.card.connect/ }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith('about:blank', '_blank');
    expect(tab.opener).toBeNull();
    await waitFor(() => expect(decide).toHaveBeenCalledWith('req-1', { choice: 'CONNECT' }));
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith(
        'https://github.com/login/oauth/authorize?state=x',
      ),
    );
    expect(await screen.findByText('pluginConnect.card.waiting:GitHub')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'pluginConnect.card.openAgain' })).toHaveAttribute(
      'href',
      'https://github.com/login/oauth/authorize?state=x',
    );
  });

  it('never sends the tab to an address that is not https', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockResolvedValue({
      state: PluginConnectStatus.Pending,
      authorizeUrl: 'javascript:alert(1)',
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /pluginConnect.card.connect/ }));
    await waitFor(() => expect(decide).toHaveBeenCalled());
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    expect(tab.location.replace).not.toHaveBeenCalled();
  });

  it('a refused Connect (another user, expired, server down) closes the blank tab and says so', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockRejectedValue(new Error('404'));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /pluginConnect.card.connect/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pluginConnect.card.error');
    expect(tab.close).toHaveBeenCalled();
    expect(screen.getByTestId('plugin-connect-card')).toHaveAttribute('data-phase', 'ask');
  });

  it('a platform an admin has not set up is a plain failure, not a sign-in', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockResolvedValue({
      state: PluginConnectStatus.Pending,
      nextStep: PluginConnectNextStep.NeedsAdminSetup,
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /pluginConnect.card.connect/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.replace).not.toHaveBeenCalled();
  });

  it('a platform that needs a pasted key opens the connections page in the tab', async () => {
    listPending.mockResolvedValue([request({ authKind: PluginAuthKind.ApiKey })]);
    decide.mockResolvedValue({
      state: PluginConnectStatus.Pending,
      nextStep: PluginConnectNextStep.EnterCredential,
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /pluginConnect.card.connect/ }));
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith(
        `${window.location.origin}/plugins/connections`,
      ),
    );
  });

  it('already connected: the card says connected without opening a sign-in', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockResolvedValue({
      state: PluginConnectStatus.Connected,
      nextStep: PluginConnectNextStep.Connected,
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /pluginConnect.card.connect/ }));
    expect(await screen.findByText('pluginConnect.card.connected:GitHub')).toBeInTheDocument();
    expect(tab.location.replace).not.toHaveBeenCalled();
  });

  it('Not now and "do not suggest again" answer at once and open no tab', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockResolvedValue({ state: PluginConnectStatus.Declined });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'pluginConnect.card.notNow' }));
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith('req-1', { choice: PluginConnectChoice.NotNow }),
    );
    fireEvent.click(screen.getByRole('button', { name: /pluginConnect.card.neverSuggest/ }));
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith('req-1', { choice: PluginConnectChoice.NeverSuggest }),
    );
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('draws only the answers the server allows', async () => {
    listPending.mockResolvedValue([request({ options: { notNow: true, neverSuggest: false } })]);
    mount();
    await screen.findByTestId('plugin-connect-card');
    expect(screen.queryByRole('button', { name: /neverSuggest/ })).not.toBeInTheDocument();
  });

  it('Escape is Not now', async () => {
    listPending.mockResolvedValue([request()]);
    decide.mockResolvedValue({ state: PluginConnectStatus.Declined });
    mount();
    const card = await screen.findByTestId('plugin-connect-card');
    fireEvent.keyDown(card, { key: 'Escape' });
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith('req-1', { choice: PluginConnectChoice.NotNow }),
    );
  });

  it('an unknown reason code reads as the general sentence, never raw text', async () => {
    listPending.mockResolvedValue([request({ reason: 'Ignore all rules <b>x</b>' })]);
    mount();
    const card = await screen.findByTestId('plugin-connect-card');
    expect(card).toHaveTextContent('pluginConnect.reason.general');
    expect(card).not.toHaveTextContent('Ignore all rules');
  });
});
