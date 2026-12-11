import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type { WatchdogAlertDetailController } from '@/types/watchdog-attack.types';
import { normaliseWatchdogAlertDetail } from '@/utilities/watchdog-alert-normalise.utility';

vi.mock('@/components/admin/watchdog/watchdog-alert-triage', () => ({
  WatchdogAlertTriage: () => null,
}));
// The AI section fetches its own data; it has its own test (watchdog-response-ui.test.tsx).
vi.mock('@/components/admin/watchdog/watchdog-alert-ai', () => ({
  WatchdogAlertAi: () => null,
}));

const alert: WatchdogAlert = {
  id: 'alert-1',
  domain: WatchdogDomain.NGINX,
  severity: WatchdogSeverity.LOW,
  explanation: 'Probe run.',
  createdAt: '2026-12-05T08:00:00.000Z',
  campaign: {
    family: 'vite-fs',
    requests: 4,
    paths: ['/@fs/etc/passwd'],
    sources: ['1.2.3.4'],
    sourceCount: 1,
    startedAt: '2026-12-05T08:00:00.000Z',
    lastAt: '2026-12-05T08:00:08.000Z',
    noise: false,
  },
};

function renderRow(row: WatchdogAlert, detail?: WatchdogAlertDetailController): void {
  render(
    <WatchdogAlertRow
      alert={row}
      onAcknowledge={vi.fn()}
      isAcknowledging={false}
      disabled={false}
      isExpanded={detail !== undefined}
      detail={detail}
      t={(key) => key}
    />,
  );
}

describe('WatchdogAlertRow summary and domain', () => {
  it('shows the campaign summary once on an expanded row, with the family the detail names', () => {
    const data = normaliseWatchdogAlertDetail({
      alert,
      evidence: { probeFamily: { id: 'vite-fs', name: 'Vite file read', cves: ['CVE-1'] } },
      guidance: null,
      context: null,
    });
    renderRow(alert, {
      data,
      isLoading: false,
      isError: false,
      error: null,
      retry: vi.fn(),
      copy: vi.fn(),
    });
    const summaries = screen.getAllByTestId('watchdog-campaign-summary');
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toHaveTextContent('CVE-1');
  });

  it('shows no domain badge, and no raw translation key, for an alert without a domain', () => {
    renderRow({ ...alert, domain: '' as WatchdogDomain });
    expect(screen.queryByText(/adminWatchdog\.heartbeats\.domains/u)).not.toBeInTheDocument();
  });
});
