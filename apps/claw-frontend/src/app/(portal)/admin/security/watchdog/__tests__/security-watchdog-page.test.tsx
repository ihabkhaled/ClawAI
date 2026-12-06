import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogPage from '@/app/(portal)/admin/security/watchdog/page';
import {
  makeEventsView,
  makeHistoryView,
  makeInsightsView,
} from '@/components/admin/watchdog/__tests__/watchdog-explorer.fixtures';
import { WatchdogActionOutcome } from '@/enums/watchdog-action-outcome.enum';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';

const mockHook = vi.fn();

vi.mock('@/hooks/admin/use-admin-security-watchdog-page', () => ({
  useAdminSecurityWatchdogPage: () => mockHook(),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const T = (key: string, params?: Record<string, string | number>): string =>
  params ? `${key}|${Object.values(params).join('|')}` : key;

const sampleAlert = {
  id: 'alert-1',
  domain: WatchdogDomain.CERT,
  severity: WatchdogSeverity.HIGH,
  explanation: 'The certificate for claw.local expires in 3 days.',
  createdAt: '2026-12-05T08:00:00.000Z',
};

const sampleAction = {
  id: 'action-1',
  domain: WatchdogDomain.CONTAINER,
  actionType: 'RESTART_CONTAINER',
  description: 'Would restart the claw-chat-service container.',
  dryRun: true,
  outcome: WatchdogActionOutcome.SIMULATED,
  createdAt: '2026-12-05T08:00:00.000Z',
};

function controller(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    t: T,
    canAcknowledge: true,
    explorer: {
      heartbeatView: { view: WatchdogHeartbeatView.CURRENT, setView: vi.fn() },
      history: makeHistoryView(),
      events: makeEventsView(),
      insights: makeInsightsView(),
    },
    heartbeats: {
      rows: [
        {
          domain: WatchdogDomain.LOG,
          status: WatchdogHeartbeatStatus.ACTIVE,
          reason: null,
          message: '',
          lastHeartbeatAt: '2026-12-05T11:59:00.000Z',
        },
      ],
      isLoading: false,
      isError: false,
      error: null,
      retry: vi.fn(),
    },
    alerts: {
      alerts: [],
      isLoading: false,
      isError: false,
      error: null,
      retry: vi.fn(),
      acknowledgingId: null,
      onAcknowledge: vi.fn(),
    },
    actions: {
      actions: [],
      isLoading: false,
      isError: false,
      error: null,
      retry: vi.fn(),
    },
    ...overrides,
  };
}

describe('AdminSecurityWatchdogPage', () => {
  it('has one page heading and one heading per section', () => {
    mockHook.mockReturnValue(controller());
    render(<AdminSecurityWatchdogPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'adminWatchdog.title' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'adminWatchdog.sections.heartbeats' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'adminWatchdog.sections.alerts' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'adminWatchdog.sections.actions' }),
    ).toBeInTheDocument();
  });

  it('shows the events explorer and the insights panel', () => {
    mockHook.mockReturnValue(controller());
    render(<AdminSecurityWatchdogPage />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'adminWatchdog.explorer.sections.events' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-table-ev')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-insights')).toBeInTheDocument();
  });

  it('shows the heartbeat strip', () => {
    mockHook.mockReturnValue(controller());
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByTestId('watchdog-heartbeat-LOG')).toBeInTheDocument();
  });

  it('shows the heartbeat load failure instead of the strip', () => {
    mockHook.mockReturnValue(
      controller({
        heartbeats: { rows: [], isLoading: false, isError: true, error: null, retry: vi.fn() },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.heartbeats.loadFailed')).toBeInTheDocument();
    expect(screen.queryByTestId('watchdog-heartbeat-LOG')).not.toBeInTheDocument();
  });

  it('shows a loading state, not ten unknown pills, while the heartbeats load', () => {
    mockHook.mockReturnValue(
      controller({
        heartbeats: { rows: [], isLoading: true, isError: false, error: null, retry: vi.fn() },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.heartbeats.loading')).toBeInTheDocument();
    expect(screen.queryByTestId('watchdog-heartbeat-LOG')).not.toBeInTheDocument();
  });

  it('retries the heartbeats on error and names the error code from the service', async () => {
    const retry = vi.fn();
    mockHook.mockReturnValue(
      controller({
        heartbeats: {
          rows: [],
          isLoading: false,
          isError: true,
          error: {
            messageKey: 'adminWatchdog.errors.sessionRevoked',
            detail: '401 SESSION_REVOKED',
          },
          retry,
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.errors.sessionRevoked')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.errors.detail|401 SESSION_REVOKED')).toBeInTheDocument();
    const user = userEvent.setup();
    const buttons = screen.getAllByRole('button', { name: 'common.retry' });
    await user.click(buttons[0] as HTMLElement);
    expect(retry).toHaveBeenCalled();
  });

  it('says all-clear only when every domain is active', () => {
    mockHook.mockReturnValue(controller());
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.alerts.emptyDescription')).toBeInTheDocument();
    expect(screen.queryByTestId('watchdog-not-monitoring')).not.toBeInTheDocument();
  });

  it('replaces the all-clear with a warning naming the idle domain and its message', () => {
    mockHook.mockReturnValue(
      controller({
        heartbeats: {
          rows: [
            {
              domain: WatchdogDomain.CONTAINER,
              status: WatchdogHeartbeatStatus.IDLE,
              reason: 'docker-unreachable',
              message: 'Docker is not reachable.',
              lastHeartbeatAt: null,
            },
          ],
          isLoading: false,
          isError: false,
          error: null,
          retry: vi.fn(),
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    const notice = screen.getByTestId('watchdog-not-monitoring');
    expect(notice).toHaveTextContent('adminWatchdog.heartbeats.domains.CONTAINER');
    expect(notice).toHaveTextContent('Docker is not reachable.');
    expect(notice).toHaveTextContent('adminWatchdog.alerts.noneButNotMonitored');
    expect(screen.queryByText('adminWatchdog.alerts.emptyDescription')).not.toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.alerts.empty')).not.toBeInTheDocument();
  });

  it('uses a title without "No alerts" when alerts are listed beside the warning', () => {
    mockHook.mockReturnValue(
      controller({
        heartbeats: {
          rows: [
            {
              domain: WatchdogDomain.CONTAINER,
              status: WatchdogHeartbeatStatus.SILENCED,
              reason: 'heartbeat-stale',
              message: 'Stopped reporting.',
              lastHeartbeatAt: null,
            },
          ],
          isLoading: false,
          isError: false,
          error: null,
          retry: vi.fn(),
        },
        alerts: {
          alerts: [sampleAlert],
          isLoading: false,
          isError: false,
          error: null,
          retry: vi.fn(),
          acknowledgingId: null,
          onAcknowledge: vi.fn(),
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    const notice = screen.getByTestId('watchdog-not-monitoring');
    expect(notice).toHaveTextContent('adminWatchdog.alerts.someNotMonitoring');
    expect(notice).not.toHaveTextContent('adminWatchdog.alerts.noneButNotMonitored');
    expect(screen.getByTestId('watchdog-alert-row')).toBeInTheDocument();
  });

  it('does not claim all-clear when the heartbeat status could not be loaded', () => {
    mockHook.mockReturnValue(
      controller({
        heartbeats: { rows: [], isLoading: false, isError: true, error: null, retry: vi.fn() },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.alerts.emptyUnverified')).toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.alerts.emptyDescription')).not.toBeInTheDocument();
  });

  it('shows the alerts error code sentence', () => {
    mockHook.mockReturnValue(
      controller({
        alerts: {
          alerts: [],
          isLoading: false,
          isError: true,
          error: {
            messageKey: 'adminWatchdog.errors.passwordChangeRequired',
            detail: '403 PASSWORD_CHANGE_REQUIRED',
          },
          retry: vi.fn(),
          acknowledgingId: null,
          onAcknowledge: vi.fn(),
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.errors.passwordChangeRequired')).toBeInTheDocument();
  });

  it('shows the alerts loading state', () => {
    mockHook.mockReturnValue(
      controller({
        alerts: {
          alerts: [],
          isLoading: true,
          isError: false,
          retry: vi.fn(),
          acknowledgingId: null,
          onAcknowledge: vi.fn(),
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByRole('status')).toHaveTextContent('adminWatchdog.alerts.loading');
  });

  it('shows the alerts empty state when there are none', () => {
    mockHook.mockReturnValue(controller());
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.alerts.empty')).toBeInTheDocument();
  });

  it('shows an alert row and acknowledges it', async () => {
    const onAcknowledge = vi.fn();
    mockHook.mockReturnValue(
      controller({
        alerts: {
          alerts: [sampleAlert],
          isLoading: false,
          isError: false,
          retry: vi.fn(),
          acknowledgingId: null,
          onAcknowledge,
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /adminWatchdog.alerts.acknowledge/ }));
    expect(onAcknowledge).toHaveBeenCalledWith('alert-1');
  });

  it('retries the alerts query on error', async () => {
    const retry = vi.fn();
    mockHook.mockReturnValue(
      controller({
        alerts: {
          alerts: [],
          isLoading: false,
          isError: true,
          error: null,
          retry,
          acknowledgingId: null,
          onAcknowledge: vi.fn(),
        },
      }),
    );
    render(<AdminSecurityWatchdogPage />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('shows the actions empty state, then a row once one exists', () => {
    mockHook.mockReturnValue(controller());
    const { rerender } = render(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('adminWatchdog.actions.empty')).toBeInTheDocument();

    mockHook.mockReturnValue(
      controller({
        actions: { actions: [sampleAction], isLoading: false, isError: false, retry: vi.fn() },
      }),
    );
    rerender(<AdminSecurityWatchdogPage />);
    expect(screen.getByText('RESTART_CONTAINER')).toBeInTheDocument();
  });
});
