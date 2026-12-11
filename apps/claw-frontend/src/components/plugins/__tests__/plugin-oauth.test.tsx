import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InstalledPluginCard } from '@/components/plugins/installed-plugin-card';
import { PluginOAuthReturnNotice } from '@/components/plugins/plugin-oauth-return-notice';
import { PluginOAuthSignInButton } from '@/components/plugins/plugin-oauth-sign-in-button';
import { PluginOAuthTargetKind } from '@/enums/plugin-oauth-target-kind.enum';
import { pluginOAuthRepository } from '@/repositories/plugins/plugin-oauth.repository';
import { pluginServersRepository } from '@/repositories/plugins/plugin-servers.repository';
import { ApiClientError } from '@/services/shared/api-client';

import { installView, tStub } from './plugins-fixtures';

const nav = vi.hoisted(() => ({ search: '', replace: vi.fn() }));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: tStub, locale: 'en', dir: 'ltr' }),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/en/plugins/servers',
  useRouter: () => ({ replace: nav.replace }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/repositories/plugins/plugin-oauth.repository', () => ({
  pluginOAuthRepository: { start: vi.fn() },
}));
vi.mock('@/repositories/plugins/plugin-servers.repository', () => ({
  pluginServersRepository: { list: vi.fn() },
}));

const start = vi.mocked(pluginOAuthRepository.start);
const assign = vi.fn();

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = '';
  vi.stubGlobal('location', { ...window.location, assign });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PluginOAuthSignInButton', () => {
  const button = () =>
    wrap(
      <PluginOAuthSignInButton
        target={{ kind: PluginOAuthTargetKind.Server, id: 's1' }}
        name="Docs"
        t={tStub}
      />,
    );
  const click = () => {
    fireEvent.click(screen.getByRole('button', { name: 'pluginsOAuth.signInTo|Docs' }));
  };

  it('starts the sign-in and goes to the https address it was given', async () => {
    start.mockResolvedValue({ authorizeUrl: 'https://login.example.com/a?x=1', expiresAt: 'x' });
    button();
    click();
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('https://login.example.com/a?x=1');
    });
    expect(start).toHaveBeenCalledWith({ kind: PluginOAuthTargetKind.Server, id: 's1' });
  });

  it.each(['http://login.example.com/a', 'javascript:alert(1)', '/relative', ''])(
    'does not follow %j',
    async (authorizeUrl) => {
      start.mockResolvedValue({ authorizeUrl, expiresAt: 'x' });
      button();
      click();
      expect(await screen.findByRole('alert')).toHaveTextContent('pluginsOAuth.errors.unsafeUrl');
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['PLUGIN_OAUTH_NOT_SUPPORTED', 'pluginsOAuth.errors.notSupported'],
    ['PLUGIN_OAUTH_NOT_CONFIGURED', 'pluginsOAuth.errors.notConfigured'],
  ])('says why %s could not start', async (code, key) => {
    start.mockRejectedValue(new ApiClientError({ message: 'no', status: 400, code }));
    button();
    click();
    expect(await screen.findByRole('alert')).toHaveTextContent(key);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('InstalledPluginCard with an OAuth plugin', () => {
  const card = (hasCredential: boolean, authKind: 'OAUTH2_PKCE' | 'NONE' = 'OAUTH2_PKCE') =>
    wrap(
      <InstalledPluginCard
        install={installView({
          authKind,
          credential: { hasCredential, kind: null, updatedAt: null },
        })}
        isPending={false}
        onToggle={vi.fn()}
        onSettings={vi.fn()}
        onUninstall={vi.fn()}
        t={tStub}
      />,
    );

  it('offers Sign in while there is no credential', () => {
    card(false);
    expect(screen.getByRole('button', { name: /pluginsOAuth.signInTo/ })).toBeInTheDocument();
    expect(screen.getByText('pluginsOAuth.notSignedIn')).toBeInTheDocument();
  });

  it('says signed in once there is one', () => {
    card(true);
    expect(screen.queryByRole('button', { name: /pluginsOAuth.signInTo/ })).toBeNull();
    expect(screen.getByText('pluginsOAuth.signedIn')).toBeInTheDocument();
  });

  it('offers nothing on a plugin without OAuth', () => {
    card(false, 'NONE');
    expect(screen.queryByRole('button', { name: /pluginsOAuth.signInTo/ })).toBeNull();
    expect(screen.queryByText('pluginsOAuth.notSignedIn')).toBeNull();
  });
});

describe('PluginOAuthReturnNotice', () => {
  beforeEach(() => {
    vi.mocked(pluginServersRepository.list).mockResolvedValue({ servers: [], limit: undefined });
  });

  it('renders nothing on an ordinary visit and leaves the address alone', () => {
    const { container } = wrap(<PluginOAuthReturnNotice />);
    expect(container).toBeEmptyDOMElement();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(pluginServersRepository.list).not.toHaveBeenCalled();
  });

  it.each([
    ['expired', 'pluginsOAuth.result.expired'],
    ['denied', 'pluginsOAuth.result.denied'],
    ['failed', 'pluginsOAuth.result.failed'],
  ])('explains reason=%s and cleans the address', (reason, key) => {
    nav.search = `connected=0&reason=${reason}`;
    wrap(<PluginOAuthReturnNotice />);
    expect(screen.getByRole('alert')).toHaveTextContent(key);
    expect(nav.replace).toHaveBeenCalledWith('/en/plugins/servers', { scroll: false });
  });

  it('names the server after a success, and can be dismissed', async () => {
    nav.search = 'connected=1&server=s1';
    vi.mocked(pluginServersRepository.list).mockResolvedValue({
      servers: [
        {
          id: 's1',
          name: 'Docs',
          url: 'https://docs.example.com',
          authKind: 'OAUTH2_PKCE',
          status: 'NEEDS_REVIEW',
          enabled: false,
          hasCredential: true,
          tools: [],
          toolCount: 0,
          toolsHash: null,
        },
      ],
      limit: undefined,
    });
    wrap(<PluginOAuthReturnNotice />);
    expect(
      await screen.findByText('pluginsOAuth.result.connectedNamedTitle|Docs'),
    ).toBeInTheDocument();
    expect(screen.getByText('pluginsOAuth.result.connectedServer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'pluginsOAuth.result.dismiss' }));
    expect(screen.queryByText('pluginsOAuth.result.connectedServer')).toBeNull();
  });
});
