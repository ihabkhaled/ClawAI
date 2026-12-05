import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import type { WatchdogAlert } from '@/types/security-watchdog.types';

function makeAlert(overrides: Partial<WatchdogAlert> = {}): WatchdogAlert {
  return {
    id: 'alert-1',
    domain: WatchdogDomain.CERT,
    severity: WatchdogSeverity.HIGH,
    explanation: 'The certificate for claw.local expires in 3 days.',
    createdAt: '2026-12-05T08:00:00.000Z',
    ...overrides,
  };
}

describe('WatchdogAlertRow', () => {
  it('shows the domain, the plain-language explanation and a translated severity word', () => {
    render(
      <WatchdogAlertRow
        alert={makeAlert()}
        onAcknowledge={vi.fn()}
        isAcknowledging={false}
        disabled={false}
        t={(key) => key}
      />,
    );
    expect(screen.getByText('adminWatchdog.heartbeats.domains.CERT')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.alerts.severity.HIGH')).toBeInTheDocument();
    expect(
      screen.getByText('The certificate for claw.local expires in 3 days.'),
    ).toBeInTheDocument();
  });

  it('invokes onAcknowledge with the alert id when clicked', async () => {
    const onAcknowledge = vi.fn();
    const user = userEvent.setup();
    render(
      <WatchdogAlertRow
        alert={makeAlert()}
        onAcknowledge={onAcknowledge}
        isAcknowledging={false}
        disabled={false}
        t={(key) => key}
      />,
    );
    await user.click(
      screen.getByRole('button', {
        name: 'adminWatchdog.alerts.acknowledge: The certificate for claw.local expires in 3 days.',
      }),
    );
    expect(onAcknowledge).toHaveBeenCalledWith('alert-1');
  });

  it('shows the acknowledging label and disables the button while in flight', () => {
    render(
      <WatchdogAlertRow
        alert={makeAlert()}
        onAcknowledge={vi.fn()}
        isAcknowledging
        disabled={false}
        t={(key) => key}
      />,
    );
    expect(screen.getByText('adminWatchdog.alerts.acknowledging')).toBeInTheDocument();
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('disables the button when the caller says acknowledging is not allowed', () => {
    render(
      <WatchdogAlertRow
        alert={makeAlert()}
        onAcknowledge={vi.fn()}
        isAcknowledging={false}
        disabled
        t={(key) => key}
      />,
    );
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('renders a severity for every known level', () => {
    for (const severity of Object.values(WatchdogSeverity)) {
      const { unmount } = render(
        <WatchdogAlertRow
          alert={makeAlert({ severity })}
          onAcknowledge={vi.fn()}
          isAcknowledging={false}
          disabled={false}
          t={(key) => key}
        />,
      );
      expect(screen.getByText(`adminWatchdog.alerts.severity.${severity}`)).toBeInTheDocument();
      unmount();
    }
  });
});
