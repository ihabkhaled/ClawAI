import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogDashboardPage from '@/app/(portal)/admin/security/watchdog/dashboard/page';
// Loaded up front: compiling the lazy chart chunk on a busy machine can outlast a findBy.
import '@/components/admin/watchdog/watchdog-dashboard-families';
import { ROUTES } from '@/constants/routes.constants';
import { Permission } from '@/enums';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';
import { normaliseWatchdogDashboard } from '@/utilities/watchdog-dashboard.utility';

const repo = vi.hoisted(() => ({ getWatchdogDashboard: vi.fn() }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), search: '' }));

vi.mock('@/repositories/admin/watchdog-dashboard.repository', () => repo);
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/admin/security/watchdog/dashboard',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const quiet = {
  funnel: { attackRequests: 0, refusedAtEdge: 0, reachedApp: 0, served: 0 },
  topAttackers: [],
  families: { names: [], timeline: [] },
  hourOfDay: [],
  needsAttention: [],
  timeToAcknowledge: { medianMinutes: null, count: 0 },
  selfTest: { lastOkAt: null, lastFailedAt: null, logToAlertSeconds: null },
};

const busy = {
  funnel: { attackRequests: 200, refusedAtEdge: 150, reachedApp: 50, served: 1 },
  topAttackers: [
    {
      source: '192.0.2.10',
      requests: 90,
      outcomes: { 'refused-at-edge': 89, served: 1 },
      banned: false,
      lastSeenAt: '2026-12-09T10:00:00.000Z',
    },
  ],
  families: {
    names: ['Path traversal'],
    timeline: [{ bucketStart: '2026-12-09T10:00:00.000Z', counts: { 'Path traversal': 7 } }],
  },
  hourOfDay: Array.from({ length: 24 }, (_, hour) => hour),
  needsAttention: [
    {
      id: 'a1',
      kind: 'attack-served',
      source: '192.0.2.10',
      outcome: 'served',
      explanation: '<img src=x onerror=alert(1)>',
      lastSeenAt: '2026-12-09T10:00:00.000Z',
    },
  ],
  timeToAcknowledge: { medianMinutes: 12.4, count: 3 },
  selfTest: {
    lastOkAt: '2026-12-09T09:00:00.000Z',
    lastFailedAt: null,
    logToAlertSeconds: 4,
  },
};

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminSecurityWatchdogDashboardPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = '';
  repo.getWatchdogDashboard.mockResolvedValue(normaliseWatchdogDashboard(busy));
});

describe('watchdog dashboard page', () => {
  it('is gated like the rest of the watchdog', () => {
    expect(requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG_DASHBOARD)).toBe(
      Permission.ADMIN_SYSTEM_VIEW,
    );
  });

  it('shows the loading state', () => {
    repo.getWatchdogDashboard.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('adminWatchdog.dashboard.loading')).toBeInTheDocument();
  });

  it('puts what needs attention first, with hostile text shown as text', async () => {
    renderPage();
    const item = await screen.findByTestId('watchdog-dashboard-attention-item');
    expect(item).toHaveTextContent('adminWatchdog.kinds.attack-served');
    expect(item).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(item.querySelector('img')).toBeNull();
    expect(screen.getAllByRole('region')[0]).toContainElement(item);
  });

  it('shows the funnel, the attackers with a profile link, hours and health', async () => {
    renderPage();
    expect(await screen.findByTestId('watchdog-dashboard-funnel-refusedAtEdge')).toHaveTextContent(
      '150',
    );
    const attackers = screen.getByRole('region', {
      name: 'adminWatchdog.dashboard.attackers.title',
    });
    const [link] = within(attackers).getAllByRole('link', {
      name: 'adminWatchdog.dashboard.attackers.profile|192.0.2.10',
    });
    expect(link).toHaveAttribute('href', '/admin/security/watchdog/addresses/192.0.2.10');
    expect(
      within(attackers).getAllByText('adminWatchdog.dashboard.attackers.notBanned').length,
    ).toBeGreaterThan(0);
    expect(await screen.findByTestId('watchdog-dashboard-family')).toHaveTextContent(
      'Path traversal',
    );
    expect(screen.getAllByTestId('watchdog-dashboard-hour')).toHaveLength(24);
    expect(screen.getByText('adminWatchdog.dashboard.ack.median|12')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.dashboard.selfTest.passed')).toBeInTheDocument();
  });

  it('says what is empty and never calls a missing self-test a pass', async () => {
    repo.getWatchdogDashboard.mockResolvedValue(normaliseWatchdogDashboard(quiet));
    renderPage();
    expect(
      await screen.findByText('adminWatchdog.dashboard.attention.empty', { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'adminWatchdog.dashboard.attention.checkWatchers' }),
    ).toHaveAttribute('href', ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS);
    expect(await screen.findByText('adminWatchdog.dashboard.families.empty')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.dashboard.ack.none')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.dashboard.selfTest.never')).toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.dashboard.selfTest.passed')).not.toBeInTheDocument();
  });

  it('shows the error with a retry', async () => {
    repo.getWatchdogDashboard.mockRejectedValue(new Error('down'));
    renderPage();
    expect(await screen.findByText('adminWatchdog.dashboard.loadFailed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(repo.getWatchdogDashboard).toHaveBeenCalledTimes(2);
  });

  it('asks for the window in the URL and writes a new choice to it', async () => {
    nav.search = 'win=7d';
    renderPage();
    await screen.findByTestId('watchdog-dashboard-attention-item');
    expect(repo.getWatchdogDashboard).toHaveBeenCalledWith('7d');
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.explorer.insights.d30' }),
    );
    expect(String(nav.replace.mock.calls[0]?.[0])).toContain('win=30d');
  });
});
