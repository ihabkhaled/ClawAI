import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityAbusePage from '@/app/(portal)/admin/security/abuse/page';
import { Permission } from '@/enums';
import { AbuseSettingKey } from '@/enums/abuse-setting-key.enum';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  set: vi.fn(),
  canEdit: true,
  asked: [] as string[],
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastApiError: vi.fn(),
}));

vi.mock('@/repositories/admin/system-settings.repository', () => ({
  systemSettingsRepository: { list: mocks.list, set: mocks.set },
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: true,
    isSuperAdmin: false,
    can: (permission: Permission) => {
      mocks.asked.push(permission);
      return permission === Permission.ADMIN_CREDIT_MANAGE ? mocks.canEdit : true;
    },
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
vi.mock('@/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showToast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    apiError: mocks.toastApiError,
  },
}));

const row = (key: AbuseSettingKey, value: string): Record<string, string> => ({
  key,
  value,
  updatedAt: '2026-11-28T00:00:00Z',
});

/** An install after the seeder ran, with one threshold an administrator edited. */
const STORED = [
  row(AbuseSettingKey.AUTO_SUSPEND_ENABLED, 'true'),
  row(AbuseSettingKey.WINDOW_MINUTES, '15'),
  row(AbuseSettingKey.RATE_LIMIT_TRIPS, '500'),
  row(AbuseSettingKey.SIGNAL_RETENTION_DAYS, '90'),
];

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminSecurityAbusePage />
    </QueryClientProvider>,
  );
}

const field = (key: AbuseSettingKey): HTMLElement =>
  document.getElementById(`abuse-setting-${key}`) ?? document.body;
const saveButton = (): HTMLElement => screen.getByRole('button', { name: 'adminSecurity.save' });
const killSwitch = (): HTMLElement =>
  screen.getByRole('switch', { name: 'adminAbuse.fields.enabled' });
const type = (key: AbuseSettingKey, value: string): void => {
  fireEvent.change(field(key), { target: { value } });
};

async function ready(): Promise<void> {
  await screen.findByTestId('abuse-group-SWITCH');
}

describe('/admin/security/abuse', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.canEdit = true;
    mocks.asked = [];
    mocks.list.mockResolvedValue(STORED);
    mocks.set.mockImplementation(async (key: string, value: string) => ({
      key,
      value,
      updatedAt: '',
    }));
  });

  it('puts the kill switch first, ahead of every number', async () => {
    renderPage();
    await ready();
    const groups = [...document.querySelectorAll('[data-testid^="abuse-group-"]')].map((node) =>
      node.getAttribute('data-testid'),
    );
    expect(groups).toEqual([
      'abuse-group-SWITCH',
      'abuse-group-TRIGGERS',
      'abuse-group-SUSPENSIONS',
      'abuse-group-RETENTION',
    ]);
    const controls = [...document.querySelectorAll('[id^="abuse-setting-security."]')].filter(
      (node) => node.tagName === 'INPUT' || node.getAttribute('role') === 'switch',
    );
    expect(controls).toHaveLength(Object.values(AbuseSettingKey).length);
    expect(controls[0]).toBe(killSwitch());
  });

  it('edits every security.abuse.* setting, showing stored values and each default', async () => {
    renderPage();
    await ready();
    expect(field(AbuseSettingKey.RATE_LIMIT_TRIPS)).toHaveValue('500');
    // No row: the box is empty and the placeholder says what applies.
    expect(field(AbuseSettingKey.FORBIDDEN_PROBES)).toHaveValue('');
    expect(field(AbuseSettingKey.FORBIDDEN_PROBES)).toHaveAttribute(
      'placeholder',
      'adminSecurity.fields.defaultPlaceholder|{"value":"200"}',
    );
    expect(
      screen.getByText('adminAbuse.fields.defaultAndRange|{"value":"90","min":0,"max":3650}'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('adminAbuse.fields.defaultAndRange|{"value":"300","min":1,"max":1000000}'),
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('with no rows at all shows defaults and a kill switch that reads ON', async () => {
    mocks.list.mockResolvedValue([]);
    renderPage();
    await ready();
    expect(killSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('abuse-switch-state')).toHaveTextContent(
      'adminAbuse.fields.enabledOn',
    );
    expect(field(AbuseSettingKey.WINDOW_MINUTES)).toHaveValue('');
    expect(saveButton()).toBeDisabled();
  });

  it('a cleared kill switch row reads ON, and any word but true reads OFF (as the service does)', async () => {
    mocks.list.mockResolvedValue([row(AbuseSettingKey.AUTO_SUSPEND_ENABLED, 'off')]);
    renderPage();
    await ready();
    expect(killSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('abuse-switch-state')).toHaveTextContent(
      'adminAbuse.fields.enabledOff',
    );
  });

  it('switching off saves exactly the word false and nothing else', async () => {
    renderPage();
    await ready();
    fireEvent.click(killSwitch());
    expect(screen.getByTestId('abuse-switch-state')).toHaveTextContent(
      'adminAbuse.fields.enabledOff',
    );
    fireEvent.click(saveButton());

    await waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(1));
    expect(mocks.set).toHaveBeenCalledWith(AbuseSettingKey.AUTO_SUSPEND_ENABLED, 'false');
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith({ title: 'adminSecurity.saved' }),
    );
  });

  it('toggling the switch off and on again leaves nothing to save', async () => {
    renderPage();
    await ready();
    fireEvent.click(killSwitch());
    fireEvent.click(killSwitch());
    expect(saveButton()).toBeDisabled();
  });

  it('saves only what changed, with leading zeros dropped', async () => {
    renderPage();
    await ready();
    type(AbuseSettingKey.SSRF_REFUSALS, ' 025 ');
    type(AbuseSettingKey.FIRST_SUSPENSION_MINUTES, '120');
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(2));
    expect(mocks.set).toHaveBeenCalledWith(AbuseSettingKey.SSRF_REFUSALS, '25');
    expect(mocks.set).toHaveBeenCalledWith(AbuseSettingKey.FIRST_SUSPENSION_MINUTES, '120');
  });

  it('emptying a stored number clears the row, so the default applies again', async () => {
    renderPage();
    await ready();
    type(AbuseSettingKey.RATE_LIMIT_TRIPS, '');
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mocks.set).toHaveBeenCalledWith(AbuseSettingKey.RATE_LIMIT_TRIPS, ''),
    );
    expect(mocks.set).toHaveBeenCalledTimes(1);
  });

  it('accepts 0 retention days (keep for ever) and saves the 0', async () => {
    renderPage();
    await ready();
    type(AbuseSettingKey.SIGNAL_RETENTION_DAYS, '0');
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mocks.set).toHaveBeenCalledWith(AbuseSettingKey.SIGNAL_RETENTION_DAYS, '0'),
    );
  });

  it.each([
    [AbuseSettingKey.WINDOW_MINUTES, '0', 1, 1440],
    [AbuseSettingKey.WINDOW_MINUTES, '1441', 1, 1440],
    [AbuseSettingKey.RATE_LIMIT_TRIPS, '0', 1, 1000000],
    [AbuseSettingKey.FORBIDDEN_PROBES, '1000001', 1, 1000000],
    [AbuseSettingKey.SSRF_REFUSALS, '-5', 1, 1000000],
    [AbuseSettingKey.FIRST_SUSPENSION_MINUTES, '1.5', 1, 525600],
    [AbuseSettingKey.SECOND_SUSPENSION_MINUTES, '1e3', 1, 525600],
    [AbuseSettingKey.THIRD_SUSPENSION_MINUTES, '525601', 1, 525600],
    [AbuseSettingKey.ESCALATION_WINDOW_DAYS, '366', 1, 365],
    [AbuseSettingKey.SIGNAL_RETENTION_DAYS, '3651', 0, 3650],
    [AbuseSettingKey.SIGNAL_RETENTION_DAYS, 'forever', 0, 3650],
    [AbuseSettingKey.RATE_LIMIT_TRIPS, '99999999999999999999', 1, 1000000],
  ])('refuses %s = %j and sends nothing', async (key, value, min, max) => {
    renderPage();
    await ready();
    type(key, value);
    fireEvent.click(saveButton());
    expect(
      await screen.findByText(`adminSecurity.errors.integerRange|${JSON.stringify({ min, max })}`),
    ).toBeInTheDocument();
    expect(field(key)).toHaveAttribute('aria-invalid', 'true');
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith({ title: 'adminSecurity.invalid' });
  });

  it('clears the error as soon as the field is edited again', async () => {
    renderPage();
    await ready();
    type(AbuseSettingKey.WINDOW_MINUTES, '0');
    fireEvent.click(saveButton());
    await screen.findByText('adminSecurity.errors.integerRange|{"min":1,"max":1440}');
    type(AbuseSettingKey.WINDOW_MINUTES, '30');
    expect(
      screen.queryByText('adminSecurity.errors.integerRange|{"min":1,"max":1440}'),
    ).not.toBeInTheDocument();
  });

  it('says that only some settings were saved when the server refuses one', async () => {
    mocks.set.mockRejectedValueOnce(new Error('403'));
    renderPage();
    await ready();
    type(AbuseSettingKey.WINDOW_MINUTES, '30');
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith({ title: 'adminSecurity.saveFailed' }),
    );
  });

  it('is read-only without ADMIN_CREDIT_MANAGE, the permission the settings PUT enforces', async () => {
    mocks.canEdit = false;
    renderPage();
    await ready();
    expect(screen.getByTestId('abuse-read-only')).toBeInTheDocument();
    expect(killSwitch()).toBeDisabled();
    for (const key of Object.values(AbuseSettingKey)) {
      expect(field(key)).toBeDisabled();
    }
    expect(saveButton()).toBeDisabled();
    fireEvent.click(killSwitch());
    fireEvent.click(saveButton());
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.asked).toContain(Permission.ADMIN_CREDIT_MANAGE);
  });

  it('shows an error state with retry when the settings cannot be read', async () => {
    mocks.list.mockRejectedValue(new Error('500'));
    renderPage();
    expect(await screen.findByText('adminSecurity.loadFailed')).toBeInTheDocument();
    mocks.list.mockResolvedValue(STORED);
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(await screen.findByTestId('abuse-group-SWITCH')).toBeInTheDocument();
  });

  it('shows the loading state until the settings arrive', () => {
    mocks.list.mockReturnValue(new Promise(() => undefined));
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('adminSecurity.loading');
  });
});
