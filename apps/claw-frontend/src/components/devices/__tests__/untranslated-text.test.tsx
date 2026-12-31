// Text that stayed English on a translated page: devices, inbox chips, workspace sync age.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeviceListRow } from '@/components/devices/device-list-row';
import { InboxFilterBar } from '@/components/inbox/inbox-filter-bar';
import { SyncHealthRow } from '@/components/workspace/sync-health-row';
import { DeviceStatus } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { DeviceListRowProps } from '@/types/device-component.types';
import type { SyncHealthRowProps } from '@/types/sync-health-component.types';

const arabic = (key: string, params?: Record<string, string | number>): string =>
  getTranslation(Locale.AR, key, params);

describe('a paired device', () => {
  it('words its status and last-seen line, and never prints the raw timestamp', () => {
    const device = {
      id: 'd1',
      name: 'Laptop',
      hostname: 'host',
      os: 'linux',
      agentVersion: '1.0.0',
      scopes: ['shell:exec'],
      status: DeviceStatus.ACTIVE,
      lastSeenAt: '2026-12-30T10:00:00.000Z',
    } as unknown as DeviceListRowProps['device'];

    const { container } = render(
      <DeviceListRow t={arabic} device={device} onRevoke={vi.fn()} isRevoking={false} />,
    );

    expect(screen.getByText(arabic('settings.devices.statusActive'))).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/ACTIVE|last seen|2026-12-30T/u);
  });
});

describe('the inbox filters', () => {
  it('shows names, not enum values', () => {
    const { container } = render(
      <InboxFilterBar
        filter={{ providers: [], types: [], needsAttention: false, hasSuggestion: false }}
        onChange={vi.fn()}
        t={arabic}
      />,
    );

    expect(container.textContent).not.toMatch(/PULL_REQUEST|MEETING|GITHUB/u);
    expect(screen.getByRole('button', { name: 'GitHub' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: arabic('inbox.filter.typeLabels.MEETING') }),
    ).toBeInTheDocument();
  });
});

describe('a connector that never synced', () => {
  it('says so in the page language', () => {
    const row = {
      name: 'n',
      provider: 'GITHUB',
      lastSyncAt: null,
      successRate24h: 1,
      cadenceSeconds: 60,
      averageDurationMs: null,
      status: 'OK',
    } as unknown as SyncHealthRowProps['row'];

    const { container } = render(
      <table>
        <tbody>
          <SyncHealthRow row={row} t={arabic} />
        </tbody>
      </table>,
    );

    expect(screen.getByText(arabic('workspaceSync.dashboard.never'))).toBeInTheDocument();
    expect(container.textContent).not.toContain('never');
  });
});
