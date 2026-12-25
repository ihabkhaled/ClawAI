import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminPluginOAuthAppsTab } from '@/components/admin/plugins/admin-plugin-oauth-apps-tab';
import { PluginOAuthTokenAuthMethod } from '@/enums/plugin-oauth-token-auth-method.enum';
import type { PluginOAuthAppView } from '@/types/plugin-oauth-apps.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}:${Object.values(params).join(',')}`,
  }),
}));

const apps = vi.hoisted(() => ({
  list: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
  publishReady: vi.fn(),
}));
vi.mock('@/repositories/plugins/plugin-oauth-apps.repository', () => ({
  pluginOAuthAppsRepository: apps,
}));
const { listConnections } = vi.hoisted(() => ({ listConnections: vi.fn() }));
const { listEntries } = vi.hoisted(() => ({ listEntries: vi.fn() }));
vi.mock('@/repositories/plugins/plugin-admin-curation.repository', () => ({
  pluginAdminCurationRepository: { listEntries },
}));
vi.mock('@/repositories/plugins/plugin-connections.repository', () => ({
  pluginConnectionsRepository: { list: listConnections },
}));

const FAKE_SECRET = 'made-up-value-for-the-test';

const stored: PluginOAuthAppView = {
  name: 'google',
  clientId: 'client-1',
  hasSecret: true,
  tokenAuthMethod: PluginOAuthTokenAuthMethod.ClientSecretPost,
  scopeSeparator: ' ',
  extraAuthorizeParams: {},
  usePkce: true,
  authorizeUrl: 'https://accounts.example/authorize',
  tokenUrl: null,
  revocationUrl: null,
  slugs: ['gmail', 'drive'],
  updatedAt: '2026-12-23T00:00:00.000Z',
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdminPluginOAuthAppsTab />
    </QueryClientProvider>,
  );
}

describe('AdminPluginOAuthAppsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apps.list.mockResolvedValue([stored]);
    const draft = {
      status: 'DRAFT',
      needsVerification: true,
      globallyEnabled: false,
      deleted: false,
    };
    listEntries.mockResolvedValue([
      { ...draft, slug: 'linear', name: 'Linear' },
      { ...draft, slug: 'notion', name: 'Notion' },
      { ...draft, slug: 'live', name: 'Live One', status: 'PUBLISHED', globallyEnabled: true },
    ]);
    listConnections.mockResolvedValue([
      { slug: 'gmail', name: 'Gmail', needsAdminSetup: false, tools: [] },
      { slug: 'slack', name: 'Slack', needsAdminSetup: true, tools: [] },
    ]);
  });

  it('shows the callback address to copy and the apps with only "a secret is stored"', async () => {
    mount();
    expect(await screen.findByText('google')).toBeInTheDocument();
    expect(screen.getByText('pluginConnect.admin.secretStored')).toBeInTheDocument();
    expect(screen.getByLabelText('pluginConnect.admin.callbackLabel')).toHaveAttribute('readonly');
    expect(document.body.textContent).not.toContain(FAKE_SECRET);
  });

  it('lists which platforms still need an app', async () => {
    mount();
    await screen.findByText('google');
    expect(await screen.findByText('Slack')).toBeInTheDocument();
  });

  it('a new app needs a secret: it is refused before anything is sent', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'pluginConnect.admin.addApp' }));
    fireEvent.change(await screen.findByLabelText('pluginConnect.admin.fields.name'), {
      target: { value: 'github' },
    });
    fireEvent.change(screen.getByLabelText('pluginConnect.admin.fields.clientId'), {
      target: { value: 'abc' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.save' }));
    expect(apps.put).not.toHaveBeenCalled();
    expect(
      await screen.findByText('pluginConnect.admin.errors.secretRequired'),
    ).toBeInTheDocument();
  });

  it('the secret field is a password box, and the secret goes up once and never comes back', async () => {
    apps.put.mockResolvedValue({ ...stored, name: 'github', slugs: ['github'] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'pluginConnect.admin.addApp' }));
    fireEvent.change(await screen.findByLabelText('pluginConnect.admin.fields.name'), {
      target: { value: 'github' },
    });
    fireEvent.change(screen.getByLabelText('pluginConnect.admin.fields.clientId'), {
      target: { value: 'abc' },
    });
    const secret = screen.getByLabelText('pluginConnect.admin.fields.clientSecret');
    expect(secret).toHaveAttribute('type', 'password');
    fireEvent.change(secret, { target: { value: FAKE_SECRET } });
    fireEvent.change(screen.getByLabelText('pluginConnect.admin.fields.slugs'), {
      target: { value: 'github' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.save' }));
    await waitFor(() => expect(apps.put).toHaveBeenCalled());
    const [name, body] = apps.put.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe('github');
    expect(body.clientSecret).toBe(FAKE_SECRET);
    await waitFor(() =>
      expect(screen.queryByLabelText('pluginConnect.admin.fields.name')).toBeNull(),
    );
    expect(document.body.textContent).not.toContain(FAKE_SECRET);
  });

  it('editing with the secret left blank keeps the stored one and the stored addresses', async () => {
    apps.put.mockResolvedValue(stored);
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'pluginConnect.admin.editApp:google' }),
    );
    const secret = await screen.findByLabelText('pluginConnect.admin.fields.clientSecret');
    expect(secret).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.save' }));
    await waitFor(() => expect(apps.put).toHaveBeenCalled());
    const body = apps.put.mock.calls[0]?.[1] as Record<string, unknown>;
    expect('clientSecret' in body).toBe(false);
    expect(body.authorizeUrl).toBe('https://accounts.example/authorize');
  });

  it('a refused save shows a sentence, not the server text', async () => {
    apps.put.mockRejectedValue(new Error('SQL leak: secret detail'));
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'pluginConnect.admin.editApp:google' }),
    );
    await screen.findByLabelText('pluginConnect.admin.fields.clientSecret');
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent('secret detail');
  });

  it('Delete asks first, then removes that app only', async () => {
    apps.remove.mockResolvedValue(undefined);
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'pluginConnect.admin.deleteApp:google' }),
    );
    expect(apps.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.deleteYes' }));
    await waitFor(() => expect(apps.remove).toHaveBeenCalledWith('google'));
  });

  it('publishes nothing until a platform is picked, and offers drafts only', async () => {
    mount();
    expect(await screen.findByRole('checkbox', { name: 'Linear' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Live One' })).toBeNull();
    const button = screen.getByRole('button', { name: 'pluginConnect.admin.publishReady' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(apps.publishReady).not.toHaveBeenCalled();
  });

  it('sends exactly the picked platforms and reports, with "run again" when more remain', async () => {
    apps.publishReady.mockResolvedValue({
      checked: 5,
      published: 2,
      signInOnly: 1,
      notReady: 1,
      failed: 0,
      remaining: 3,
    });
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Notion' }));
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.publishReady' }));
    await waitFor(() => expect(apps.publishReady).toHaveBeenCalledTimes(1));
    expect(apps.publishReady).toHaveBeenCalledWith(['notion']);
    expect(await screen.findByText('pluginConnect.admin.publishResult:5,3,1')).toBeInTheDocument();
    expect(screen.getByText('pluginConnect.admin.publishRemaining:3')).toBeInTheDocument();
  });

  it('a failed publish says so', async () => {
    apps.publishReady.mockRejectedValue(new Error('down'));
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Notion' }));
    fireEvent.click(screen.getByRole('button', { name: 'pluginConnect.admin.publishReady' }));
    expect(await screen.findByText('pluginConnect.admin.publishFailed')).toBeInTheDocument();
  });
});
