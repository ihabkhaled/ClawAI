import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SyncHealthDashboardView } from '@/components/workspace/sync-health-dashboard';
import { SyncHealthRow } from '@/components/workspace/sync-health-row';
import { FreshnessBand } from '@/enums/freshness-band.enum';
import { WorkspaceConnectorStatus } from '@/enums/workspace-connector-status.enum';
import { WorkspaceProvider } from '@/enums/workspace-provider.enum';
import type { ConnectorSyncHealth } from '@/types/workspace-sync.types';

const row: ConnectorSyncHealth = {
  connectorId: 'connector-1',
  name: 'GitHub',
  provider: WorkspaceProvider.GITHUB,
  status: WorkspaceConnectorStatus.CONNECTED,
  cadenceSeconds: 300,
  lastSyncAt: null,
  nextRunAt: null,
  freshnessBand: FreshnessBand.FRESH,
  successRate24h: 1,
  averageDurationMs: 120,
  activeRunCount: 0,
  consecutiveFailures: 0,
  lastErrorCode: null,
  pausedAt: null,
  pauseReason: null,
};

describe('SyncHealthRow mobile layout', () => {
  it('exposes every health value in a labeled mobile card', () => {
    const { container } = render(
      <table>
        <tbody>
          <SyncHealthRow row={row} t={(key) => key} />
        </tbody>
      </table>,
    );

    expect(container.querySelector('tr')).toHaveClass('touch:block');
    expect(container.querySelectorAll('td')).toHaveLength(7);
    expect(container.querySelector('td')).toHaveAttribute(
      'data-label',
      'workspaceSync.dashboard.col.connector',
    );
  });
});

describe('SyncHealth readable values', () => {
  it('shows the provider name and a translated status, never the raw enum', () => {
    const { container } = render(
      <table>
        <tbody>
          <SyncHealthRow row={row} t={(key) => key} />
        </tbody>
      </table>,
    );

    expect(container.textContent).toContain('workspaceConnectors.connected');
    expect(container.textContent).not.toContain('CONNECTED');
    expect(container.textContent).not.toContain('GITHUB');
  });

  it('shows the last scheduler tick as an age, not an ISO timestamp', () => {
    const lastTickAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const { container } = render(
      <SyncHealthDashboardView
        t={(key) => key}
        dashboard={{
          generatedAt: lastTickAt,
          connectors: [],
          providerSummaries: [],
          scheduler: { enabled: true, lastTickAt, activeRuns: 0, dlqBacklog: 0 },
        }}
      />,
    );

    expect(container.textContent).not.toContain(lastTickAt);
    expect(container.textContent).toContain('5 minutes ago');
  });
});
