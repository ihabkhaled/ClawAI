import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogAlertsPage from '@/app/(portal)/admin/security/watchdog/alerts/page';
import AdminSecurityWatchdogSuppressionsPage from '@/app/(portal)/admin/security/watchdog/suppressions/page';
import { WatchdogAlertTriage } from '@/components/admin/watchdog/watchdog-alert-triage';

const repo = vi.hoisted(() => ({
  getWatchdogTriage: vi.fn(),
  addWatchdogNote: vi.fn(),
  snoozeWatchdogAlert: vi.fn(),
  resolveWatchdogAlert: vi.fn(),
  bulkAcknowledgeWatchdogAlerts: vi.fn(),
  listWatchdogSuppressions: vi.fn(),
  createWatchdogSuppression: vi.fn(),
  revokeWatchdogSuppression: vi.fn(),
  listWatchdogFalsePositives: vi.fn(),
}));
const alertsRepo = vi.hoisted(() => ({
  searchWatchdogAlerts: vi.fn(),
  acknowledgeWatchdogAlert: vi.fn(),
  getWatchdogAlertDetail: vi.fn(),
  downloadWatchdogExport: vi.fn(),
}));
const permission = vi.hoisted(() => ({ allowed: true }));

vi.mock('@/repositories/admin/security-watchdog-triage.repository', () => repo);
vi.mock('@/repositories/admin/security-watchdog.repository', () => alertsRepo);
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ can: () => permission.allowed }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/security/watchdog/alerts',
  useSearchParams: () => new URLSearchParams(''),
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  params ? `${key}|${Object.values(params).join('|')}` : key;

const HOSTILE = '<img src=x onerror=alert(1)>';
const key = (suffix: string): string => `adminWatchdog.triage.${suffix}`;

function renderWithClient(element: ReactElement): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  permission.allowed = true;
  repo.getWatchdogTriage.mockResolvedValue({
    notes: [{ id: 'n1', text: HOSTILE, authorId: 'admin-1', at: '2026-12-09T10:00:00.000Z' }],
    snoozedUntil: null,
    resolution: null,
  });
  repo.addWatchdogNote.mockResolvedValue(undefined);
  repo.snoozeWatchdogAlert.mockResolvedValue(undefined);
  repo.resolveWatchdogAlert.mockResolvedValue(undefined);
  repo.bulkAcknowledgeWatchdogAlerts.mockResolvedValue({ acknowledged: 2 });
  repo.createWatchdogSuppression.mockResolvedValue(undefined);
  repo.revokeWatchdogSuppression.mockResolvedValue(undefined);
  repo.listWatchdogFalsePositives.mockResolvedValue([
    { kind: 'attack-signature', pattern: HOSTILE, count: 3, lastAt: '2026-12-09T10:00:00.000Z' },
  ]);
  repo.listWatchdogSuppressions.mockResolvedValue([
    {
      id: 's1',
      kind: 'path-sweep',
      source: null,
      pathPrefix: HOSTILE,
      reason: 'our scanner',
      authorId: 'admin-1',
      createdAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      revokedAt: null,
      hits: 7,
    },
  ]);
});

describe('WatchdogAlertTriage', () => {
  it('shows a hostile note as plain text and adds a trimmed one', async () => {
    renderWithClient(<WatchdogAlertTriage alertId="a1" t={t} />);
    expect(await screen.findByText(HOSTILE)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    const add = screen.getByRole('button', { name: key('notes.add') });
    expect(add).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: key('notes.label') }), '  checked  ');
    await userEvent.click(add);
    await waitFor(() => expect(repo.addWatchdogNote).toHaveBeenCalledWith('a1', 'checked'));
    await waitFor(() => expect(repo.getWatchdogTriage).toHaveBeenCalledTimes(2));
  });

  it('snoozes with the preset minutes', async () => {
    renderWithClient(<WatchdogAlertTriage alertId="a1" t={t} />);
    await userEvent.click(await screen.findByRole('button', { name: key('snooze.day1') }));
    await waitFor(() => expect(repo.snoozeWatchdogAlert).toHaveBeenCalledWith('a1', 1440));
  });

  it.each([
    ['resolve.markFalsePositive', 'false-positive'],
    ['resolve.markHandled', 'handled'],
  ])('needs a reason for %s', async (button, resolution) => {
    renderWithClient(<WatchdogAlertTriage alertId="a1" t={t} />);
    const mark = await screen.findByRole('button', { name: key(button) });
    expect(mark).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: key('resolve.reason') }), 'ours');
    await userEvent.click(mark);
    await waitFor(() =>
      expect(repo.resolveWatchdogAlert).toHaveBeenCalledWith('a1', resolution, 'ours'),
    );
  });

  it('shows a load failure with a retry', async () => {
    repo.getWatchdogTriage.mockRejectedValue(new Error('down'));
    renderWithClient(<WatchdogAlertTriage alertId="a1" t={t} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(key('loadFailed'));
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    await waitFor(() => expect(repo.getWatchdogTriage).toHaveBeenCalledTimes(2));
  });

  it('disables every control without the permission', async () => {
    permission.allowed = false;
    renderWithClient(<WatchdogAlertTriage alertId="a1" t={t} />);
    await screen.findByText(HOSTILE);
    for (const control of [...screen.getAllByRole('button'), ...screen.getAllByRole('textbox')]) {
      expect(control).toBeDisabled();
    }
  });
});

describe('bulk acknowledge on the alerts page', () => {
  const alert = (id: string, acknowledgedAt?: string): Record<string, unknown> => ({
    id,
    domain: 'CERT',
    severity: 'HIGH',
    explanation: `Alert ${id}`,
    createdAt: '2026-12-05T08:00:00.000Z',
    ...(acknowledgedAt === undefined ? {} : { acknowledgedAt }),
  });

  beforeEach(() => {
    alertsRepo.searchWatchdogAlerts.mockResolvedValue({
      items: [alert('a1'), alert('a2'), alert('a3', '2026-12-05T09:00:00.000Z')],
      total: 3,
      page: 1,
      pageSize: 25,
      totalPages: 1,
      facets: {},
    });
  });

  it('sends only the selected alerts', async () => {
    renderWithClient(<AdminSecurityWatchdogAlertsPage />);
    await userEvent.click(
      await screen.findByRole('checkbox', { name: `${key('bulk.selectOne')}|Alert a2` }),
    );
    await userEvent.click(screen.getByRole('button', { name: key('bulk.acknowledge') }));
    await waitFor(() => expect(repo.bulkAcknowledgeWatchdogAlerts).toHaveBeenCalledWith(['a2']));
  });

  it('selects every open alert, never an acknowledged one', async () => {
    renderWithClient(<AdminSecurityWatchdogAlertsPage />);
    await userEvent.click(await screen.findByRole('checkbox', { name: key('bulk.selectAll') }));
    expect(
      screen.queryByRole('checkbox', { name: `${key('bulk.selectOne')}|Alert a3` }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: key('bulk.acknowledge') }));
    await waitFor(() =>
      expect(repo.bulkAcknowledgeWatchdogAlerts).toHaveBeenCalledWith(['a1', 'a2']),
    );
  });
});

describe('suppressions page', () => {
  it('lists rules and the report as plain text and says what a rule never hides', async () => {
    renderWithClient(<AdminSecurityWatchdogSuppressionsPage />);
    const row = await screen.findByTestId('watchdog-suppression-row');
    for (const text of ['adminWatchdog.kinds.path-sweep', 'our scanner', 'admin-1', '7', HOSTILE]) {
      expect(row).toHaveTextContent(text);
    }
    expect(await screen.findByTestId('watchdog-false-positive-row')).toHaveTextContent(HOSTILE);
    expect(screen.getByText(key('suppressions.neverHides'))).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('creates a rule from the filled fields only', async () => {
    renderWithClient(<AdminSecurityWatchdogSuppressionsPage />);
    const submit = screen.getByRole('button', { name: key('suppressions.create') });
    expect(submit).toBeDisabled();
    await userEvent.type(
      screen.getByRole('textbox', { name: key('suppressions.kind') }),
      'path-sweep',
    );
    await userEvent.type(screen.getByRole('textbox', { name: key('suppressions.reason') }), 'ours');
    await userEvent.click(submit);
    await waitFor(() =>
      expect(repo.createWatchdogSuppression).toHaveBeenCalledWith({
        kind: 'path-sweep',
        reason: 'ours',
        days: 30,
      }),
    );
  });

  it('revokes only after the confirmation', async () => {
    renderWithClient(<AdminSecurityWatchdogSuppressionsPage />);
    const open = await screen.findByRole('button', {
      name: `${key('suppressions.revoke')}: adminWatchdog.kinds.path-sweep`,
    });
    await userEvent.click(open);
    expect(repo.revokeWatchdogSuppression).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: key('suppressions.revoke') }),
    );
    await waitFor(() => expect(repo.revokeWatchdogSuppression).toHaveBeenCalledWith('s1'));
  });
});
