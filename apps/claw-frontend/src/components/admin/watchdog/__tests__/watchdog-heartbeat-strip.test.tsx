import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WatchdogHeartbeatStrip } from '@/components/admin/watchdog/watchdog-heartbeat-strip';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogHeartbeatRow } from '@/types/security-watchdog.types';

const ROWS: WatchdogHeartbeatRow[] = [
  {
    domain: WatchdogDomain.LOG,
    lastSeenAt: '2026-12-05T11:59:00.000Z',
    status: WatchdogHeartbeatStatus.GREEN,
  },
  {
    domain: WatchdogDomain.CERT,
    lastSeenAt: '2026-12-05T11:00:00.000Z',
    status: WatchdogHeartbeatStatus.STALE,
  },
  {
    domain: WatchdogDomain.VULN,
    lastSeenAt: '2026-12-04T00:00:00.000Z',
    status: WatchdogHeartbeatStatus.DEAD,
  },
  { domain: WatchdogDomain.MCP, lastSeenAt: null, status: WatchdogHeartbeatStatus.UNKNOWN },
];

describe('WatchdogHeartbeatStrip', () => {
  it('renders one entry per row, each naming its domain', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(screen.getByTestId('watchdog-heartbeat-LOG')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-heartbeat-CERT')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-heartbeat-VULN')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-heartbeat-MCP')).toBeInTheDocument();
  });

  it('pairs every status colour with a status word, never colour alone', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(screen.getByText('adminWatchdog.heartbeats.status.GREEN')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.heartbeats.status.STALE')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.heartbeats.status.DEAD')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.heartbeats.status.UNKNOWN')).toBeInTheDocument();
  });

  it('shows "never reported" text for a domain with no heartbeat, not a blank', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    const mcpItem = screen.getByTestId('watchdog-heartbeat-MCP');
    expect(mcpItem).toHaveAttribute(
      'title',
      expect.stringContaining('adminWatchdog.heartbeats.never'),
    );
  });

  it('has an accessible list label naming the section', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(
      screen.getByRole('list', { name: 'adminWatchdog.sections.heartbeats' }),
    ).toBeInTheDocument();
  });
});
