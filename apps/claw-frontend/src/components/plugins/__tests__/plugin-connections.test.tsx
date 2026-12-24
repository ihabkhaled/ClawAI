import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginConnectionsPage } from '@/components/plugins/plugin-connections-page';
import { Permission } from '@/enums/permission.enum';
import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import { PluginToolPermission } from '@/enums/plugin-tool-permission.enum';
import type { PluginConnectionView } from '@/types/plugin-connections.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}:${Object.values(params).join(',')}`,
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/plugins/connections',
  useSearchParams: () => new URLSearchParams(),
}));

const { can } = vi.hoisted(() => ({ can: vi.fn() }));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ can, canAny: vi.fn(), isAdmin: false, isSuperAdmin: false }),
}));

const { list, setPermission, disconnect, startConnect } = vi.hoisted(() => ({
  list: vi.fn(),
  setPermission: vi.fn(),
  disconnect: vi.fn(),
  startConnect: vi.fn(),
}));
vi.mock('@/repositories/plugins/plugin-connections.repository', () => ({
  pluginConnectionsRepository: { list, setPermission, disconnect },
}));
vi.mock('@/services/plugins/plugin-connect.service', () => ({
  startPlatformConnection: startConnect,
}));

function platform(overrides: Partial<PluginConnectionView> = {}): PluginConnectionView {
  return {
    slug: 'github',
    name: 'GitHub',
    iconKey: 'github',
    category: 'DEVELOPMENT',
    connected: false,
    needsAdminSetup: false,
    tools: [],
    ...overrides,
  };
}

const connectedGithub = platform({
  connected: true,
  accountLabel: 'octo-user',
  tools: [
    {
      name: 'list_issues',
      title: 'List issues',
      risk: PluginRiskLevel.Read,
      permission: PluginToolPermission.Ask,
    },
    {
      name: 'create_issue',
      title: 'Create an issue',
      risk: PluginRiskLevel.Write,
      permission: PluginToolPermission.Always,
    },
    {
      name: 'delete_repo',
      title: 'Delete a repo',
      risk: PluginRiskLevel.Destructive,
      permission: PluginToolPermission.Ask,
    },
  ],
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PluginConnectionsPage />
    </QueryClientProvider>,
  );
}

describe('PluginConnectionsPage', () => {
  let tab: {
    closed: boolean;
    opener: unknown;
    close: () => void;
    location: { replace: () => void };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    can.mockReturnValue(false);
    tab = { closed: false, opener: {}, close: vi.fn(), location: { replace: vi.fn() } };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    setPermission.mockResolvedValue([]);
    disconnect.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists the platforms by category with the connected account', async () => {
    list.mockResolvedValue([
      connectedGithub,
      platform({ slug: 'slack', name: 'Slack', category: 'COMMUNICATION' }),
    ]);
    mount();
    expect(await screen.findAllByTestId('plugin-connection-card')).toHaveLength(2);
    expect(screen.getByText('pluginConnect.connections.signedInAs:octo-user')).toBeInTheDocument();
    expect(screen.getAllByRole('region').length).toBeGreaterThanOrEqual(2);
  });

  it('search narrows the list', async () => {
    list.mockResolvedValue([connectedGithub, platform({ slug: 'slack', name: 'Slack' })]);
    mount();
    await screen.findAllByTestId('plugin-connection-card');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'sla' } });
    await waitFor(() => expect(screen.getAllByTestId('plugin-connection-card')).toHaveLength(1));
    expect(screen.getByRole('heading', { name: 'Slack' })).toBeInTheDocument();
  });

  it('an ordinary user never sees a platform an admin has not set up; an admin does, with a link', async () => {
    list.mockResolvedValue([platform({ slug: 'google', name: 'Google', needsAdminSetup: true })]);
    const { unmount } = mount();
    await waitFor(() => expect(list).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('plugin-connection-card')).toBeNull());
    unmount();

    can.mockImplementation((permission: Permission) => permission === Permission.PLUGINS_ADMIN);
    mount();
    const card = await screen.findByTestId('plugin-connection-card');
    expect(within(card).getByText('pluginConnect.connections.needsAdminSetup')).toBeInTheDocument();
    expect(
      within(card).getByRole('link', { name: 'pluginConnect.connections.setUpApp' }),
    ).toHaveAttribute('href', '/admin/plugins?tab=oauth-apps');
    expect(within(card).getByRole('button', { name: /connectTo/ })).toBeDisabled();
  });

  it('Connect opens the tab in the click and sends it to the server address', async () => {
    list.mockResolvedValue([platform()]);
    startConnect.mockResolvedValue({
      kind: 'SIGN_IN',
      authorizeUrl: 'https://github.com/login/oauth/authorize',
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /connectTo/ }));
    expect(window.open).toHaveBeenCalledWith('about:blank', '_blank');
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith('https://github.com/login/oauth/authorize'),
    );
  });

  it('a failed Connect closes the blank tab and shows a sentence, not the server text', async () => {
    list.mockResolvedValue([platform()]);
    startConnect.mockRejectedValue(new Error('boom: secret detail'));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /connectTo/ }));
    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent('secret detail');
    expect(tab.close).toHaveBeenCalled();
  });

  it('per-tool Ask, Always and Never, with Always withheld from a delete tool', async () => {
    list.mockResolvedValue([connectedGithub]);
    mount();
    await screen.findByTestId('plugin-connection-card');
    const issues = screen.getByRole('group', { name: /toolPermission:List issues/ });
    expect(within(issues).getAllByRole('button')).toHaveLength(3);
    const destructive = screen.getByRole('group', { name: /toolPermission:Delete a repo/ });
    expect(within(destructive).getAllByRole('button')).toHaveLength(2);

    fireEvent.click(
      within(issues).getByRole('button', { name: 'pluginConnect.connections.permission.never' }),
    );
    await waitFor(() =>
      expect(setPermission).toHaveBeenCalledWith('github', {
        toolName: 'list_issues',
        permission: PluginToolPermission.Never,
      }),
    );
  });

  it('"all reads" and "all changes" set one risk class, and delete is not among them', async () => {
    list.mockResolvedValue([connectedGithub]);
    mount();
    await screen.findByTestId('plugin-connection-card');
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(2);
    fireEvent.click(switches[0] as HTMLElement);
    await waitFor(() =>
      expect(setPermission).toHaveBeenCalledWith('github', {
        risk: PluginRiskLevel.Read,
        permission: PluginToolPermission.Always,
      }),
    );
    expect(switches[1]).toBeChecked();
  });

  it('Disconnect asks once, then deletes only that platform', async () => {
    list.mockResolvedValue([connectedGithub]);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /disconnectFrom/ }));
    expect(disconnect).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'pluginConnect.connections.disconnectYes' }),
    );
    await waitFor(() => expect(disconnect).toHaveBeenCalledWith('github'));
  });

  it('cancelling the Disconnect question changes nothing', async () => {
    list.mockResolvedValue([connectedGithub]);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /disconnectFrom/ }));
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.connections.cancel' }));
    expect(disconnect).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /disconnectFrom/ })).toBeInTheDocument();
  });

  it('shows a retry when plugin-service is down', async () => {
    list.mockRejectedValue(new Error('down'));
    mount();
    expect(await screen.findByText('pluginConnect.connections.errorTitle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.retry' })).toBeInTheDocument();
  });
});
