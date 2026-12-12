import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminRegistrySettingsPage from '@/app/(portal)/admin/settings/[scope]/page';
import { Permission } from '@/enums';
import {
  RegistrySettingAppliesAt,
  RegistrySettingDanger,
  RegistrySettingSource,
  RegistrySettingType,
} from '@/enums/registry-setting.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { RegistrySettingView } from '@/types/registry-settings.types';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  reset: vi.fn(),
  history: vi.fn(),
  canManage: true,
  toastSuccess: vi.fn(),
}));

vi.mock('@/repositories/admin/registry-settings.repository', () => ({
  registrySettingsRepository: {
    list: mocks.list,
    update: mocks.update,
    reset: mocks.reset,
    history: mocks.history,
  },
}));
vi.mock('next/navigation', () => ({ useParams: () => ({ scope: 'auth' }) }));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: true,
    isSuperAdmin: false,
    can: (permission: Permission) =>
      permission === Permission.ADMIN_SETTINGS_MANAGE ? mocks.canManage : true,
    canAny: () => true,
  }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${JSON.stringify(params)}`,
    locale: 'en',
  }),
}));
vi.mock('@/hooks/chat/use-available-models', () => ({
  useAvailableModels: () => ({
    isLoading: false,
    groupedModels: [
      {
        provider: 'GEMINI',
        label: 'Google Gemini',
        models: [{ provider: 'GEMINI', model: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' }],
      },
    ],
  }),
}));
vi.mock('@/components/chat/model-picker', () => ({
  ModelPicker: (props: { value: string | null; ariaLabel?: string }) => (
    <div data-testid="shared-model-picker" data-value={props.value ?? ''} />
  ),
}));
vi.mock('@/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showToast: { success: mocks.toastSuccess, error: vi.fn(), apiError: vi.fn() },
}));

function setting(overrides: Partial<RegistrySettingView>): RegistrySettingView {
  return {
    key: 'auth.maxAttempts',
    type: RegistrySettingType.Int,
    value: 60,
    default: 30,
    min: 5,
    max: 3600,
    step: null,
    options: null,
    unit: 'seconds',
    description: 'How long a code lives.',
    group: 'Sign-in',
    version: 3,
    updatedAt: null,
    updatedBy: null,
    isDefault: false,
    source: RegistrySettingSource.Stored,
    danger: RegistrySettingDanger.None,
    appliesAt: RegistrySettingAppliesAt.Live,
    canEdit: true,
    orphan: false,
    ...overrides,
  };
}

const ROWS: RegistrySettingView[] = [
  setting({}),
  setting({
    key: 'auth.lockout',
    value: true,
    type: RegistrySettingType.Bool,
    default: true,
    isDefault: true,
    min: null,
    max: null,
    group: 'Abuse',
    version: 0,
  }),
  setting({
    key: 'auth.dangerous',
    danger: RegistrySettingDanger.Dangerous,
    group: 'Abuse',
    version: 7,
  }),
  setting({
    key: 'auth.defaultModel',
    type: RegistrySettingType.ModelId,
    value: 'gemini-2.5-pro',
    default: 'gemini-2.5-pro',
    min: null,
    max: null,
    unit: '',
    group: 'Models',
    isDefault: true,
  }),
  setting({ key: 'auth.legacy', type: null, orphan: true, group: 'Models', canEdit: false }),
];

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminRegistrySettingsPage />
    </QueryClientProvider>,
  );
}

const row = (key: string): HTMLElement => screen.getByTestId(`registry-setting-${key}`);
const inRow = (key: string, name: string): HTMLElement =>
  within(row(key)).getByRole('button', { name });
const valueBox = (): HTMLElement => screen.getByRole('textbox', { name: 'auth.maxAttempts' });
const reasonBox = (): HTMLElement => screen.getByLabelText('registrySettings.form.reason');
const save = (): HTMLElement =>
  screen.getByRole('button', { name: 'registrySettings.action.save' });

async function openEdit(key = 'auth.maxAttempts'): Promise<void> {
  await screen.findByTestId(`registry-setting-${key}`);
  fireEvent.click(inRow(key, 'registrySettings.action.edit'));
  await screen.findByTestId('registry-edit-dialog');
}

describe('/admin/settings/[scope]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.canManage = true;
    mocks.list.mockResolvedValue({ scope: 'auth', items: ROWS });
    mocks.update.mockResolvedValue(ROWS[0]);
    mocks.reset.mockResolvedValue(ROWS[0]);
    mocks.history.mockResolvedValue([]);
  });

  it('lists every definition grouped by category with value, default and version', async () => {
    renderPage();
    await screen.findByTestId('registry-group-Sign-in');
    expect(screen.getByTestId('registry-group-Abuse')).toBeInTheDocument();
    expect(screen.getByTestId('registry-group-Models')).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledWith('auth');
    const first = row('auth.maxAttempts');
    expect(within(first).getByTestId('registry-setting-value')).toHaveTextContent('60 seconds');
    expect(first).toHaveTextContent('How long a code lives.');
    expect(first).toHaveTextContent('30 seconds');
    expect(first).toHaveTextContent('registrySettings.fact.rangeValue|{"min":"5","max":"3600"}');
    expect(
      within(row('auth.dangerous')).getByTestId('registry-setting-danger'),
    ).toBeInTheDocument();
    expect(
      within(row('auth.legacy')).getByTestId('registry-setting-unsupported'),
    ).toBeInTheDocument();
  });

  it('saves one key with its reason and the version it was looking at', async () => {
    renderPage();
    await openEdit();
    fireEvent.change(valueBox(), { target: { value: '90' } });
    fireEvent.change(reasonBox(), { target: { value: ' raise it for the launch ' } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('auth', 'auth.maxAttempts', {
        value: 90,
        reason: 'raise it for the launch',
        expectedVersion: 3,
      }),
    );
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('registry-edit-dialog')).toBeNull());
    expect(mocks.list.mock.calls.length).toBeGreaterThan(1);
  });

  it('wants a reason and sends nothing without one', async () => {
    renderPage();
    await openEdit();
    fireEvent.change(valueBox(), { target: { value: '90' } });
    fireEvent.click(save());
    expect(await screen.findByTestId('registry-edit-error')).toHaveTextContent(
      'registrySettings.form.reasonRequired',
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('judges the typed value by the bounds the server sent, never its own', async () => {
    mocks.list.mockResolvedValue({
      scope: 'auth',
      items: [setting({ min: 11, max: 20, value: 12 })],
    });
    renderPage();
    await openEdit();
    fireEvent.change(reasonBox(), { target: { value: 'because' } });
    fireEvent.change(valueBox(), { target: { value: '10' } });
    fireEvent.click(save());
    expect(await screen.findByTestId('registry-edit-error')).toHaveTextContent('"min":"11"');
    fireEvent.change(valueBox(), { target: { value: '21' } });
    fireEvent.click(save());
    expect(await screen.findByTestId('registry-edit-error')).toHaveTextContent('"max":"20"');
    fireEvent.change(valueBox(), { target: { value: '1.5' } });
    fireEvent.click(save());
    expect(await screen.findByTestId('registry-edit-error')).toHaveTextContent(
      'registrySettings.issue.notWhole',
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('shows the server sentence when the server refuses the value', async () => {
    mocks.update.mockRejectedValue(
      new ApiClientError({
        message: 'The value must be between 5 and 3600.',
        status: 400,
        code: 'SETTING_OUT_OF_BOUNDS',
      }),
    );
    renderPage();
    await openEdit();
    fireEvent.change(valueBox(), { target: { value: '90' } });
    fireEvent.change(reasonBox(), { target: { value: 'because' } });
    fireEvent.click(save());
    expect(await screen.findByText('The value must be between 5 and 3600.')).toBeInTheDocument();
    expect(screen.getByTestId('registry-edit-dialog')).toBeInTheDocument();
  });

  it('says someone else changed it on a 409 and reloads on request', async () => {
    mocks.update.mockRejectedValue(
      new ApiClientError({
        message: 'version conflict',
        status: 409,
        code: 'SETTING_VERSION_CONFLICT',
      }),
    );
    renderPage();
    await openEdit();
    fireEvent.change(valueBox(), { target: { value: '90' } });
    fireEvent.change(reasonBox(), { target: { value: 'because' } });
    fireEvent.click(save());
    expect(await screen.findByText('registrySettings.failure.conflict')).toBeInTheDocument();
    const callsBefore = mocks.list.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'registrySettings.failure.reload' }));
    await waitFor(() => expect(mocks.list.mock.calls.length).toBeGreaterThan(callsBefore));
    await waitFor(() => expect(screen.queryByTestId('registry-edit-dialog')).toBeNull());
  });

  it('asks again before a danger-tier key is sent', async () => {
    renderPage();
    await openEdit('auth.dangerous');
    const box = screen.getByRole('textbox', { name: 'auth.dangerous' });
    fireEvent.change(box, { target: { value: '100' } });
    fireEvent.change(reasonBox(), { target: { value: 'a long enough reason' } });
    fireEvent.click(save());
    expect(await screen.findByText(/registrySettings\.confirm\.title/)).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'registrySettings.confirm.confirm' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('auth', 'auth.dangerous', {
        value: 100,
        reason: 'a long enough reason',
        expectedVersion: 7,
      }),
    );
  });

  it('resets to the default with a reason, after a confirmation, and not for a default row', async () => {
    renderPage();
    await screen.findByTestId('registry-setting-auth.maxAttempts');
    expect(
      within(row('auth.lockout')).queryByRole('button', { name: 'registrySettings.action.reset' }),
    ).toBeNull();
    fireEvent.click(inRow('auth.maxAttempts', 'registrySettings.action.reset'));
    const dialog = await screen.findByTestId('registry-reset-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'registrySettings.reset.confirm' }));
    expect(mocks.reset).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('registrySettings.form.reason'), {
      target: { value: 'back to normal' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'registrySettings.reset.confirm' }));
    await waitFor(() =>
      expect(mocks.reset).toHaveBeenCalledWith('auth', 'auth.maxAttempts', {
        reason: 'back to normal',
        expectedVersion: 3,
      }),
    );
  });

  it('offers the shared model picker for a model-valued setting, never a text box', async () => {
    renderPage();
    await openEdit('auth.defaultModel');
    const picker = screen.getByTestId('shared-model-picker');
    expect(picker).toHaveAttribute('data-value', 'GEMINI::gemini-2.5-pro');
    expect(screen.queryByRole('textbox', { name: 'auth.defaultModel' })).toBeNull();
  });

  it('shows the change history of a key', async () => {
    mocks.history.mockResolvedValue([
      {
        key: 'auth.maxAttempts',
        action: 'update',
        version: 3,
        oldValue: '30',
        newValue: '60',
        reason: 'more room',
        actor: 'admin-1',
        createdAt: '2026-12-12T10:00:00Z',
      },
    ]);
    renderPage();
    await screen.findByTestId('registry-setting-auth.maxAttempts');
    fireEvent.click(inRow('auth.maxAttempts', 'registrySettings.action.history'));
    const list = await screen.findByTestId('registry-history-list');
    expect(list).toHaveTextContent('more room');
    expect(list).toHaveTextContent('"from":"30","to":"60"');
    expect(mocks.history).toHaveBeenCalledWith('auth', 'auth.maxAttempts');
  });

  it('hides every write control from a viewer but keeps the history', async () => {
    mocks.canManage = false;
    renderPage();
    await screen.findByTestId('registry-setting-auth.maxAttempts');
    expect(screen.getByTestId('registry-read-only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'registrySettings.action.edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'registrySettings.action.reset' })).toBeNull();
    expect(
      within(row('auth.maxAttempts')).getByRole('button', {
        name: 'registrySettings.action.history',
      }),
    ).toBeInTheDocument();
  });

  it('shows an error state with a retry when the list cannot be read', async () => {
    mocks.list.mockRejectedValueOnce(new ApiClientError({ message: 'x', status: 500 }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'common.retry' }));
    await screen.findByTestId('registry-group-Sign-in');
  });
});
