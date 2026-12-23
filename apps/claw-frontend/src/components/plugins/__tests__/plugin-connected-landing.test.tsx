import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginConnectedLanding } from '@/components/plugins/plugin-connected-landing';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}:${Object.values(params).join(',')}`,
  }),
}));

let query = 'slug=github&connected=1';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(query),
}));

const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/repositories/plugins/plugin-connections.repository', () => ({
  pluginConnectionsRepository: { list },
}));

const { timing } = vi.hoisted(() => ({ timing: vi.fn() }));
vi.mock('@/repositories/plugins/plugin-connect-requests.repository', () => ({
  pluginConnectRequestsRepository: { timing },
}));
const CLOSE_DELAY_MS = 2500;

const { announce } = vi.hoisted(() => ({ announce: vi.fn() }));
vi.mock('@/utilities/plugin-connected-channel.utility', () => ({ announceConnected: announce }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PluginConnectedLanding />
    </QueryClientProvider>,
  );
}

describe('PluginConnectedLanding', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.clearAllMocks();
    list.mockResolvedValue([{ slug: 'github', name: 'GitHub' }]);
    timing.mockResolvedValue({ closeDelayMs: CLOSE_DELAY_MS });
    vi.spyOn(window, 'close').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('tells the opener, shows plain text, and closes itself after a moment', async () => {
    query = 'slug=github&connected=1';
    mount();
    expect(announce).toHaveBeenCalledWith({ slug: 'github', connected: true });
    expect(screen.getByTestId('plugin-connected-landing')).toHaveTextContent(
      'pluginConnect.landing.closeHint',
    );
    expect(window.close).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CLOSE_DELAY_MS - 100);
    });
    expect(window.close).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(window.close).toHaveBeenCalled();
  });

  it('never closes the tab on a guess when the server timings cannot be read', async () => {
    query = 'slug=github&connected=1';
    timing.mockRejectedValue(new Error('down'));
    mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(announce).toHaveBeenCalledWith({ slug: 'github', connected: true });
    expect(window.close).not.toHaveBeenCalled();
  });

  it('keeps working text and two links when the browser refuses to close the tab', () => {
    query = 'slug=github&connected=1';
    mount();
    expect(screen.getByRole('link', { name: 'pluginConnect.landing.backToChat' })).toHaveAttribute(
      'href',
      '/chat',
    );
    expect(screen.getByRole('link', { name: 'pluginConnect.landing.manage' })).toHaveAttribute(
      'href',
      '/plugins/connections',
    );
  });

  it('says it failed when the provider says so', () => {
    query = 'slug=github&connected=0&reason=DENIED';
    mount();
    expect(announce).toHaveBeenCalledWith({ slug: 'github', connected: false });
    expect(screen.getByTestId('plugin-connected-landing')).toHaveTextContent(
      'pluginConnect.landing.failedTitle',
    );
  });

  it('ignores a platform name that is not a plain slug: tells no one', () => {
    query = 'slug=%3Cscript%3E&connected=1';
    mount();
    expect(announce).not.toHaveBeenCalled();
  });
});
