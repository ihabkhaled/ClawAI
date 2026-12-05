import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogPage from '@/app/(portal)/admin/security/watchdog/page';
import { WatchdogActionOutcome } from '@/enums/watchdog-action-outcome.enum';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';

const mockHook = vi.fn();

vi.mock('@/hooks/admin/use-admin-security-watchdog-page', () => ({
  useAdminSecurityWatchdogPage: () => mockHook(),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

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
    t: (key: string) => key,
    canAcknowledge: true,
    heartbeats: {
      rows: [
        { domain: WatchdogDomain.LOG, lastSeenAt: null, status: WatchdogHeartbeatStatus.UNKNOWN },
      ],
      isLoading: false,
      isError: false,
      retry: vi.fn(),
    },
    alerts: {
      alerts: [],
      isLoading: false,
      isError: false,
      retry: vi.fn(),
      acknowledgingId: null,
      onAcknowledge: vi.fn(),
    },
    actions: {
      actions: [],
      isLoading: false,
      isError: false,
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

  it('shows the heartbeat strip', () => {
    mockHook.mockReturnValue(controller());
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByTestId('watchdog-heartbeat-LOG')).toBeInTheDocument();
  });

  it('shows the heartbeat load failure instead of the strip', () => {
    mockHook.mockReturnValue(
      controller({ heartbeats: { rows: [], isLoading: false, isError: true, retry: vi.fn() } }),
    );
    render(<AdminSecurityWatchdogPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('adminWatchdog.heartbeats.loadFailed');
    expect(screen.queryByTestId('watchdog-heartbeat-LOG')).not.toBeInTheDocument();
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
