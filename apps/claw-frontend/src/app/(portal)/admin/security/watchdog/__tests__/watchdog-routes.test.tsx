import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogActionsPage from '@/app/(portal)/admin/security/watchdog/actions/page';
import AdminSecurityWatchdogAlertsPage from '@/app/(portal)/admin/security/watchdog/alerts/page';
import AdminSecurityWatchdogEventsPage from '@/app/(portal)/admin/security/watchdog/events/page';
import AdminSecurityWatchdogHeartbeatsPage from '@/app/(portal)/admin/security/watchdog/heartbeats/page';
import AdminSecurityWatchdogLayout from '@/app/(portal)/admin/security/watchdog/layout';
import AdminSecurityWatchdogPage from '@/app/(portal)/admin/security/watchdog/page';
import { ROUTES } from '@/constants/routes.constants';
import { Permission } from '@/enums';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';

const repo = vi.hoisted(() => ({
  listWatchdogHeartbeats: vi.fn(),
  listWatchdogHeartbeatHistory: vi.fn(),
  listWatchdogEvents: vi.fn(),
  searchWatchdogAlerts: vi.fn(),
  searchWatchdogActions: vi.fn(),
  getWatchdogAlertDetail: vi.fn(),
  getWatchdogInsights: vi.fn(),
  acknowledgeWatchdogAlert: vi.fn(),
  downloadWatchdogExport: vi.fn(),
}));
const nav = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  search: '',
  pathname: '/admin/security/watchdog',
}));
const saveBlob = vi.hoisted(() => vi.fn());

vi.mock('@/repositories/admin/security-watchdog.repository', () => repo);
vi.mock('@/repositories/admin/security-watchdog-row-flagging.repository', () => ({
  getWatchdogRowFlagging: vi.fn(async () => ({
    enabled: false,
    updatedAt: null,
    updatedByUserId: null,
  })),
  setWatchdogRowFlagging: vi.fn(),
}));
vi.mock('@/utilities/file-download.utility', () => ({ saveBlobDownload: saveBlob }));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1, facets: {} };

function renderRoute(element: ReactElement): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

/** The names of the repository calls a route made. */
function called(): string[] {
  return Object.entries(repo)
    .filter(([, mock]) => mock.mock.calls.length > 0)
    .map(([name]) => name)
    .sort();
}

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = '';
  nav.pathname = ROUTES.ADMIN_SECURITY_WATCHDOG;
  repo.listWatchdogHeartbeats.mockResolvedValue([
    { domain: 'LOG', state: 'IDLE', reason: 'feed-not-wired', message: 'No feed.' },
  ]);
  repo.listWatchdogHeartbeatHistory.mockResolvedValue(emptyPage);
  repo.listWatchdogEvents.mockResolvedValue({
    ...emptyPage,
    facets: { verdict: [{ value: 'incident', count: 2 }] },
  });
  repo.searchWatchdogAlerts.mockResolvedValue({ ...emptyPage, total: 3 });
  repo.searchWatchdogActions.mockResolvedValue(emptyPage);
  repo.getWatchdogAlertDetail.mockRejectedValue(new Error('no-detail'));
});

describe('watchdog layout', () => {
  it('has one h1 and a link per route, marking the current one', () => {
    nav.pathname = `/ar${ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS}`;
    renderRoute(
      <AdminSecurityWatchdogLayout>
        <p>child</p>
      </AdminSecurityWatchdogLayout>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('adminWatchdog.title');
    const links = within(
      screen.getByRole('navigation', { name: 'adminWatchdog.pages.nav.label' }),
    ).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      ROUTES.ADMIN_SECURITY_WATCHDOG,
      ROUTES.ADMIN_SECURITY_WATCHDOG_DASHBOARD,
      ROUTES.ADMIN_SECURITY_WATCHDOG_ON_CALL,
      ROUTES.ADMIN_SECURITY_WATCHDOG_POSTURE,
      ROUTES.ADMIN_SECURITY_WATCHDOG_SIGNALS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_INSIGHTS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_ACTIONS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_SUPPRESSIONS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_BLOCKS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_AI,
    ]);
    expect(links.filter((link) => link.getAttribute('aria-current') === 'page')).toEqual([
      links[6],
    ]);
  });

  it('gates every sub-route like the parent', () => {
    for (const route of [
      ROUTES.ADMIN_SECURITY_WATCHDOG_DASHBOARD,
      ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_INSIGHTS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_ACTIONS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_SUPPRESSIONS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_BLOCKS,
      ROUTES.ADMIN_SECURITY_WATCHDOG_AI,
    ]) {
      expect(requiredPermissionForPath(route)).toBe(Permission.ADMIN_SYSTEM_VIEW);
    }
  });
});

describe('watchdog overview', () => {
  it('shows the gap notice, counts linking to filtered events and open alerts', async () => {
    renderRoute(<AdminSecurityWatchdogPage />);
    expect(await screen.findByTestId('watchdog-not-monitoring')).toHaveTextContent('No feed.');
    expect(await screen.findByTestId('watchdog-open-alerts')).toHaveTextContent('|3');
    const link = await screen.findByRole('link', {
      name: 'adminWatchdog.pages.overview.verdictLink|adminWatchdog.pages.verdict.incident|2',
    });
    const href = link.getAttribute('href') ?? '';
    expect(href).toContain(`${ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS}?ev_verdict=incident&ev_from=`);
    expect(called()).toEqual([
      'listWatchdogEvents',
      'listWatchdogHeartbeats',
      'searchWatchdogAlerts',
    ]);
  });

  it('shows refused and served attacks apart, each linking to its events', async () => {
    repo.listWatchdogEvents.mockResolvedValue({
      ...emptyPage,
      facets: {
        outcome: [
          { value: 'refused', count: 4 },
          { value: 'not-found', count: 3 },
          { value: 'served', count: 1 },
        ],
      },
    });
    renderRoute(<AdminSecurityWatchdogPage />);
    const refused = await screen.findByTestId('watchdog-outcome-refused');
    expect(refused).toHaveTextContent('7');
    expect(refused.getAttribute('href')).toContain('ev_out=refused-at-edge%2Crate-limited');
    const served = screen.getByTestId('watchdog-outcome-served');
    expect(served).toHaveTextContent('1');
    expect(served.getAttribute('href')).toContain('ev_out=served&ev_from=');
    expect(screen.queryByTestId('watchdog-outcome-review')).not.toBeInTheDocument();
    expect(repo.listWatchdogEvents).toHaveBeenCalledTimes(1);
  });

  it('events and alerts: send the outcome filter from the URL', async () => {
    nav.search = 'ev_out=served,unknown&al_out=served';
    renderRoute(<AdminSecurityWatchdogEventsPage />);
    renderRoute(<AdminSecurityWatchdogAlertsPage />);
    await waitFor(() => expect(repo.searchWatchdogAlerts).toHaveBeenCalled());
    expect(repo.listWatchdogEvents.mock.calls[0]?.[0]).toMatchObject({
      outcome: ['served', 'unknown'],
    });
    expect(repo.searchWatchdogAlerts.mock.calls[0]?.[0]).toMatchObject({ outcome: ['served'] });
  });

  it('downloads the incident report for the chosen window and says when it was cut', async () => {
    nav.search = 'report=7d';
    const blob = new Blob(['x']);
    repo.downloadWatchdogExport.mockResolvedValue({ blob, filename: 'r.md', truncated: true });
    renderRoute(<AdminSecurityWatchdogPage />);
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.pages.export.markdown' }),
    );
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'r.md'));
    const [dataset, format, filters] = repo.downloadWatchdogExport.mock.calls[0] as [
      string,
      string,
      { from: string; to: string },
    ];
    expect([dataset, format]).toEqual(['report', 'md']);
    const days = (Date.parse(filters.to) - Date.parse(filters.from)) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    expect(await screen.findByText('adminWatchdog.pages.export.truncated')).toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['view=history', `${ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS}?view=history`],
    ['view=current', `${ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS}?view=current`],
    ['view=current&ev_q=ssh', `${ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS}?view=current&ev_q=ssh`],
    ['hb_dom=log', `${ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS}?hb_dom=log&view=history`],
    ['win=7d', `${ROUTES.ADMIN_SECURITY_WATCHDOG_INSIGHTS}?win=7d`],
  ])('sends the old link ?%s to its new route', (search, target) => {
    nav.search = search;
    renderRoute(<AdminSecurityWatchdogPage />);
    expect(nav.replace).toHaveBeenCalledWith(target);
    expect(repo.searchWatchdogAlerts).not.toHaveBeenCalled();
  });
});

describe('watchdog list routes fetch only their own data', () => {
  it('alerts: searches, acknowledges, expands and exports the current filters', async () => {
    nav.search = 'al_q=ssh&al_page=2&al_sev=high';
    repo.searchWatchdogAlerts.mockResolvedValue({
      ...emptyPage,
      total: 30,
      page: 2,
      totalPages: 2,
      items: [
        {
          id: 'a1',
          domain: 'CERT',
          severity: 'HIGH',
          explanation: 'Expiring.',
          createdAt: '2026-12-05T08:00:00.000Z',
          verdict: 'posture',
          kind: 'cert-expiry',
        },
      ],
    });
    repo.acknowledgeWatchdogAlert.mockResolvedValue({ id: 'a1', acknowledgedAt: 'x' });
    repo.downloadWatchdogExport.mockResolvedValue({
      blob: new Blob(),
      filename: 'a.csv',
      truncated: false,
    });
    renderRoute(<AdminSecurityWatchdogAlertsPage />);
    await screen.findByTestId('watchdog-alert-row');
    expect(screen.getByText('adminWatchdog.pages.search.hint')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.pages.verdict.posture')).toBeInTheDocument();

    expect(repo.getWatchdogAlertDetail).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.pages.alerts.showDetails' }),
    );
    expect(screen.getByTestId('watchdog-alert-detail')).toHaveTextContent('cert-expiry');
    await waitFor(() => expect(repo.getWatchdogAlertDetail).toHaveBeenCalledWith('a1'));
    expect(await screen.findByText('adminWatchdog.attack.detail.failed')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.alerts.acknowledge: Expiring.' }),
    );
    await waitFor(() => expect(repo.acknowledgeWatchdogAlert).toHaveBeenCalledWith('a1'));

    await userEvent.click(screen.getByRole('button', { name: 'adminWatchdog.pages.export.csv' }));
    await waitFor(() => expect(repo.downloadWatchdogExport).toHaveBeenCalled());
    const [dataset, format, filters] = repo.downloadWatchdogExport.mock.calls[0] as [
      string,
      string,
      Record<string, unknown>,
    ];
    expect([dataset, format]).toEqual(['alerts', 'csv']);
    expect(filters).toMatchObject({ q: 'ssh', severity: ['high'], acknowledged: 'false' });
    expect(filters).not.toHaveProperty('page');
    expect(filters).not.toHaveProperty('pageSize');
    expect(called()).toEqual([
      'acknowledgeWatchdogAlert',
      'downloadWatchdogExport',
      'getWatchdogAlertDetail',
      'searchWatchdogAlerts',
    ]);
  });

  it('actions: sends no sort field', async () => {
    renderRoute(<AdminSecurityWatchdogActionsPage />);
    expect(await screen.findByText('adminWatchdog.actions.empty')).toBeInTheDocument();
    expect(repo.searchWatchdogActions.mock.calls[0]?.[0]).not.toHaveProperty('sort');
    expect(repo.searchWatchdogActions.mock.calls[0]?.[0]).toMatchObject({ order: 'desc' });
    expect(called()).toEqual(['searchWatchdogActions']);
  });

  it('events: filters by verdict from the URL', async () => {
    nav.search = 'ev_verdict=incident,attack';
    renderRoute(<AdminSecurityWatchdogEventsPage />);
    await waitFor(() => expect(repo.listWatchdogEvents).toHaveBeenCalled());
    expect(repo.listWatchdogEvents.mock.calls[0]?.[0]).toMatchObject({
      verdict: ['incident', 'attack'],
    });
    expect(screen.getByTestId('watchdog-filter-verdict')).toBeInTheDocument();
    expect(called()).toEqual(['listWatchdogEvents']);
  });

  it('heartbeats: fetches the history only on the history view', async () => {
    renderRoute(<AdminSecurityWatchdogHeartbeatsPage />);
    expect(await screen.findByTestId('watchdog-heartbeat-LOG')).toBeInTheDocument();
    expect(called()).toEqual(['listWatchdogHeartbeats']);
  });

  it('heartbeats: ?view=history opens the history table', async () => {
    nav.search = 'view=history';
    renderRoute(<AdminSecurityWatchdogHeartbeatsPage />);
    await waitFor(() => expect(repo.listWatchdogHeartbeatHistory).toHaveBeenCalled());
    expect(screen.getByTestId('watchdog-table-hb')).toBeInTheDocument();
  });
});

describe('watchdog overview never claims an unproven all-clear', () => {
  beforeEach(() => {
    repo.searchWatchdogAlerts.mockResolvedValue(emptyPage);
  });

  it('says the status is unverified when the heartbeats fail, with the code and a retry', async () => {
    repo.listWatchdogHeartbeats.mockRejectedValue(
      Object.assign(new Error('revoked'), { status: 401, code: 'SESSION_REVOKED' }),
    );
    renderRoute(<AdminSecurityWatchdogPage />);
    expect(await screen.findByText('adminWatchdog.errors.sessionRevoked')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.errors.detail|401 SESSION_REVOKED')).toBeInTheDocument();
    expect(await screen.findByText('adminWatchdog.alerts.emptyUnverified')).toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.alerts.emptyDescription')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    await waitFor(() => expect(repo.listWatchdogHeartbeats).toHaveBeenCalledTimes(2));
  });

  it('shows the warning instead of the all-clear while a watcher is idle', async () => {
    renderRoute(<AdminSecurityWatchdogPage />);
    expect(await screen.findByTestId('watchdog-open-alerts')).toHaveTextContent('|0');
    expect(await screen.findByTestId('watchdog-not-monitoring')).toHaveTextContent(
      'adminWatchdog.alerts.noneButNotMonitored',
    );
    expect(screen.queryByText('adminWatchdog.alerts.emptyDescription')).not.toBeInTheDocument();
  });

  it('shows a failed alert count with a retry', async () => {
    repo.searchWatchdogAlerts.mockImplementation(async () => {
      throw new Error('alerts-down');
    });
    renderRoute(<AdminSecurityWatchdogPage />);
    expect(await screen.findByText('adminWatchdog.alerts.loadFailed')).toBeInTheDocument();
    expect(screen.queryByTestId('watchdog-open-alerts')).not.toBeInTheDocument();
  });
});
