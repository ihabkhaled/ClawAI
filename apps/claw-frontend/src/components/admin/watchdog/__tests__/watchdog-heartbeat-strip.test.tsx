import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WatchdogHeartbeatStrip } from '@/components/admin/watchdog/watchdog-heartbeat-strip';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogHeartbeatRow } from '@/types/security-watchdog.types';

const ROWS: WatchdogHeartbeatRow[] = [
  {
    domain: WatchdogDomain.LOG,
    status: WatchdogHeartbeatStatus.ACTIVE,
    reason: null,
    message: 'Reporting.',
    lastHeartbeatAt: new Date().toISOString(),
  },
  {
    domain: WatchdogDomain.CONTAINER,
    status: WatchdogHeartbeatStatus.IDLE,
    reason: 'docker-unreachable',
    message: 'Docker is not reachable.',
    lastHeartbeatAt: '2026-12-05T11:00:00.000Z',
  },
  {
    domain: WatchdogDomain.VULN,
    status: WatchdogHeartbeatStatus.SILENCED,
    reason: 'heartbeat-stale',
    message: 'The watcher stopped reporting.',
    lastHeartbeatAt: '2026-12-04T00:00:00.000Z',
  },
  {
    domain: WatchdogDomain.MCP,
    status: WatchdogHeartbeatStatus.UNKNOWN,
    reason: null,
    message: '',
    lastHeartbeatAt: null,
  },
];

describe('WatchdogHeartbeatStrip', () => {
  it('renders one entry per row, each naming its domain', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(screen.getByTestId('watchdog-heartbeat-LOG')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-heartbeat-CONTAINER')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-heartbeat-VULN')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-heartbeat-MCP')).toBeInTheDocument();
  });

  it('pairs every status colour with a status word, never colour alone', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(screen.getByText('adminWatchdog.heartbeats.status.ACTIVE')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.heartbeats.status.IDLE')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.heartbeats.status.SILENCED')).toBeInTheDocument();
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

  it('shows the last heartbeat age for an active watcher and the message and reason for an idle one', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(screen.getByTestId('watchdog-heartbeat-LOG')).toHaveTextContent(
      'adminWatchdog.heartbeats.lastHeartbeat',
    );
    const idle = screen.getByTestId('watchdog-heartbeat-CONTAINER');
    expect(idle).toHaveTextContent('Docker is not reachable.');
    expect(idle).toHaveTextContent('docker-unreachable');
    expect(screen.getByTestId('watchdog-heartbeat-VULN')).toHaveTextContent(
      'The watcher stopped reporting.',
    );
  });

  it('has an accessible list label naming the section', () => {
    render(<WatchdogHeartbeatStrip rows={ROWS} t={(key) => key} />);
    expect(
      screen.getByRole('list', { name: 'adminWatchdog.sections.heartbeats' }),
    ).toBeInTheDocument();
  });
});
