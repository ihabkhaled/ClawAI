import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { WatchdogAlertRequest } from '@/components/admin/watchdog/watchdog-alert-request';
import { WatchdogDashboardGlossary } from '@/components/admin/watchdog/watchdog-dashboard-glossary';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { WATCHDOG_GLOSSARY_ID } from '@/constants/watchdog-attack.constants';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import { normaliseWatchdogAlertDetail } from '@/utilities/watchdog-alert-normalise.utility';

const t = (key: string): string => key;

const alert: WatchdogAlert = {
  id: 'alert-1',
  domain: WatchdogDomain.NGINX,
  severity: WatchdogSeverity.LOW,
  explanation: 'Probe.',
  createdAt: '2026-12-05T08:00:00.000Z',
};

function renderRequest(evidence: Record<string, unknown>): void {
  const data = normaliseWatchdogAlertDetail({ alert, evidence });
  render(<WatchdogAlertRequest alert={alert} data={data} t={t} />);
}

describe('request facts in the alert detail', () => {
  it('shows the scanning tool, host, upstream and request id', () => {
    renderRequest({
      path: '/.env',
      scanner: 'Nuclei',
      host: 'claw.local',
      upstream: '172.18.0.5:3000',
      requestId: 'abc123',
    });
    for (const value of ['Nuclei', 'claw.local', '172.18.0.5:3000', 'abc123']) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
    expect(screen.getByText('adminWatchdog.attack.detail.scanner')).toBeInTheDocument();
  });

  it('leaves their labels out when the log line did not carry them', () => {
    renderRequest({ path: '/x' });
    for (const field of ['scanner', 'host', 'upstream', 'requestId']) {
      expect(screen.queryByText(`adminWatchdog.attack.detail.${field}`)).not.toBeInTheDocument();
    }
  });
});

describe('help links to the glossary', () => {
  it('wraps an outcome pill in a link to the glossary', () => {
    render(<WatchdogOutcomePill outcome="served" t={t} />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toContain(`/dashboard#${WATCHDOG_GLOSSARY_ID}`);
    expect(link).toContainElement(screen.getByTestId('watchdog-outcome-pill'));
  });

  it('opens the glossary when a pill on the same page is clicked, and has no links inside it', async () => {
    render(
      <>
        <WatchdogOutcomePill outcome="served" t={t} />
        <WatchdogDashboardGlossary t={t} />
      </>,
    );
    const glossary = document.getElementById(WATCHDOG_GLOSSARY_ID);
    expect(glossary).not.toHaveAttribute('open');
    expect(screen.getAllByRole('link', { hidden: true })).toHaveLength(1);
    await userEvent.click(screen.getByRole('link'));
    expect(glossary).toHaveAttribute('open');
  });
});
