import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogCurrentHeartbeatsTable } from '@/components/admin/watchdog/watchdog-current-heartbeats-table';
import { WatchdogHistoryTable } from '@/components/admin/watchdog/watchdog-history-table';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';

import { echoT, makeHistoryView } from './watchdog-explorer.fixtures';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('WatchdogHistoryTable', () => {
  it('prints state, severity word and reason code for a row', () => {
    render(<WatchdogHistoryTable view={makeHistoryView()} t={echoT} />);
    const row = screen.getByTestId('watchdog-history-row');
    expect(within(row).getByText('adminWatchdog.explorer.state.idle')).toBeInTheDocument();
    expect(within(row).getByText('adminWatchdog.explorer.severity.medium')).toBeInTheDocument();
    expect(within(row).getByText('heartbeat-stale')).toBeInTheDocument();
    expect(within(row).getByText('db-postgres')).toBeInTheDocument();
    expect(within(row).getAllByRole('cell')[0]?.getAttribute('data-label')).toBe(
      'adminWatchdog.explorer.col.time',
    );
  });

  it('shows the empty state when there is no history', () => {
    render(<WatchdogHistoryTable view={makeHistoryView({ rows: [], total: 0 })} t={echoT} />);
    expect(screen.getByText('adminWatchdog.explorer.table.empty')).toBeInTheDocument();
  });
});

describe('WatchdogCurrentHeartbeatsTable', () => {
  it('prints the status word and the severity class word, never colour alone', () => {
    render(
      <WatchdogCurrentHeartbeatsTable
        rows={[
          {
            domain: WatchdogDomain.CONTAINER,
            status: WatchdogHeartbeatStatus.SILENCED,
            reason: 'host-collector-stale',
            message: 'The collector is stale.',
            lastHeartbeatAt: null,
            severity: 'critical',
            intervalSeconds: 30,
          },
        ]}
        t={echoT}
      />,
    );
    const row = screen.getByTestId('watchdog-heartbeat-CONTAINER');
    expect(row).toHaveTextContent('adminWatchdog.heartbeats.status.SILENCED');
    expect(row).toHaveTextContent('adminWatchdog.explorer.severity.critical');
    expect(row).toHaveTextContent('host-collector-stale');
    expect(row).toHaveTextContent('adminWatchdog.explorer.table.interval|30');
    expect(row).toHaveTextContent('adminWatchdog.heartbeats.never');
  });
});
