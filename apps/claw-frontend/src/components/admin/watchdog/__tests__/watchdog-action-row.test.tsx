import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WatchdogActionRow } from '@/components/admin/watchdog/watchdog-action-row';
import { WatchdogActionOutcome } from '@/enums/watchdog-action-outcome.enum';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import type { WatchdogAction } from '@/types/security-watchdog.types';

function makeAction(overrides: Partial<WatchdogAction> = {}): WatchdogAction {
  return {
    id: 'action-1',
    domain: WatchdogDomain.CONTAINER,
    actionType: 'RESTART_CONTAINER',
    description: 'Would restart the claw-chat-service container after 3 health-check failures.',
    dryRun: true,
    outcome: WatchdogActionOutcome.SIMULATED,
    createdAt: '2026-12-05T08:00:00.000Z',
    ...overrides,
  };
}

describe('WatchdogActionRow', () => {
  it('shows the domain, action type, description and outcome', () => {
    render(<WatchdogActionRow action={makeAction()} t={(key) => key} />);
    expect(screen.getByText('adminWatchdog.heartbeats.domains.CONTAINER')).toBeInTheDocument();
    expect(screen.getByText('RESTART_CONTAINER')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Would restart the claw-chat-service container after 3 health-check failures.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.actions.outcome.SIMULATED')).toBeInTheDocument();
  });

  it('marks a dry run with a visible badge', () => {
    render(<WatchdogActionRow action={makeAction({ dryRun: true })} t={(key) => key} />);
    expect(screen.getByTestId('watchdog-action-dry-run')).toHaveTextContent(
      'adminWatchdog.actions.dryRun',
    );
  });

  it('shows no dry-run badge for a real action', () => {
    render(
      <WatchdogActionRow
        action={makeAction({ dryRun: false, outcome: WatchdogActionOutcome.SUCCEEDED })}
        t={(key) => key}
      />,
    );
    expect(screen.queryByTestId('watchdog-action-dry-run')).not.toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.actions.outcome.SUCCEEDED')).toBeInTheDocument();
  });

  it('renders every outcome', () => {
    for (const outcome of Object.values(WatchdogActionOutcome)) {
      const { unmount } = render(
        <WatchdogActionRow action={makeAction({ outcome })} t={(key) => key} />,
      );
      expect(screen.getByText(`adminWatchdog.actions.outcome.${outcome}`)).toBeInTheDocument();
      unmount();
    }
  });

  it('shows who acted and on what (a fail2ban ban of an IP)', () => {
    render(
      <WatchdogActionRow
        action={makeAction({
          source: 'fail2ban',
          target: '1.2.3.4',
          description: 'IP 1.2.3.4 banned',
        })}
        t={(key, params) => (params ? `${key}|${Object.values(params).join('|')}` : key)}
      />,
    );
    const origin = screen.getByTestId('watchdog-action-origin');
    expect(origin).toHaveTextContent(
      'adminWatchdog.explorer.actions.source|adminWatchdog.explorer.actions.sourceName.fail2ban',
    );
    expect(origin).toHaveTextContent('adminWatchdog.explorer.actions.target|1.2.3.4');
  });

  it('prints an unknown source as the service wrote it and omits the line when there is none', () => {
    const { rerender } = render(
      <WatchdogActionRow
        action={makeAction({ source: 'custom-tool', target: null })}
        t={(key, params) => (params ? `${key}|${Object.values(params).join('|')}` : key)}
      />,
    );
    expect(screen.getByTestId('watchdog-action-origin')).toHaveTextContent('custom-tool');
    rerender(<WatchdogActionRow action={makeAction()} t={(key) => key} />);
    expect(screen.queryByTestId('watchdog-action-origin')).not.toBeInTheDocument();
  });
});
