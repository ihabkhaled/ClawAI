import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WatchdogDashboardAttackers } from '@/components/admin/watchdog/watchdog-dashboard-attackers';
import { WatchdogDashboardGlossary } from '@/components/admin/watchdog/watchdog-dashboard-glossary';
import { WatchdogEventsTable } from '@/components/admin/watchdog/watchdog-events-table';
import { WatchdogInsightsChart } from '@/components/admin/watchdog/watchdog-insights-chart';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import { getWatchdogFamilyTitle } from '@/utilities/watchdog-family-title.utility';
import { openWatchdogGlossary } from '@/utilities/watchdog-glossary.utility';
import { getWatchdogHeartbeatTextClass } from '@/utilities/watchdog-heartbeat-style.utility';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

import { echoT, makeEventsView, makeInsightsView, sampleEvent } from './watchdog-explorer.fixtures';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(() => {
  window.location.hash = '';
});

describe('watchdog events without a kind', () => {
  it('shows a dash instead of crashing the page', () => {
    expect(getWatchdogKindTitle(echoT, null)).toBe('—');
    expect(getWatchdogKindTitle(echoT, undefined)).toBe('—');
    render(
      <WatchdogEventsTable
        view={makeEventsView({ rows: [{ ...sampleEvent, kind: null }] })}
        t={echoT}
      />,
    );
    expect(within(screen.getByTestId('watchdog-event-row')).getByText('—')).toBeInTheDocument();
  });
});

describe('watchdog events table accessibility', () => {
  it('takes the sort buttons out of the card layout and keeps the column name', () => {
    render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    const header = screen.getAllByRole('columnheader')[0] as HTMLElement;
    expect(within(header).getByRole('button').className).toContain('touch:hidden');
    expect(
      within(header).getByText('adminWatchdog.explorer.col.time', { selector: 'span' }),
    ).toBeInTheDocument();
  });

  it('points aria-controls only at a panel that exists, with no unreachable scroll box', () => {
    const name = /adminWatchdog\.explorer\.table\.(show|hide)Evidence/;
    const { rerender } = render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    expect(screen.getByRole('button', { name })).not.toHaveAttribute('aria-controls');

    rerender(<WatchdogEventsTable view={makeEventsView({ expandedId: 'ev-1' })} t={echoT} />);
    const id = screen.getByRole('button', { name }).getAttribute('aria-controls') ?? '';
    expect(document.getElementById(id)).not.toBeNull();
    expect(document.querySelector('pre')?.className).not.toContain('overflow');
  });
});

describe('watchdog colours and names', () => {
  it('uses a dark shade for status words in the light theme', () => {
    expect(getWatchdogHeartbeatTextClass(WatchdogHeartbeatStatus.ACTIVE)).toContain(
      'text-emerald-800',
    );
    expect(getWatchdogHeartbeatTextClass(WatchdogHeartbeatStatus.IDLE)).toContain('text-amber-800');
  });

  it('says the severity of the chart in words: legend, tooltip and screen-reader list', () => {
    const { data } = makeInsightsView();
    if (data === null) {
      throw new Error('fixture has no data');
    }
    const { container } = render(<WatchdogInsightsChart data={data} t={echoT} />);
    expect(screen.getByTestId('watchdog-insights-legend')).toHaveTextContent(
      'adminWatchdog.explorer.severity.high: 1',
    );
    const withSeverity = 'adminWatchdog.explorer.severity.low: 3';
    expect(screen.getAllByTestId('watchdog-insights-bar')[1]?.getAttribute('title')).toContain(
      withSeverity,
    );
    expect(container.querySelector('figcaption')).toHaveTextContent(withSeverity);
  });

  it('writes attack families in words', () => {
    expect(getWatchdogFamilyTitle(echoT, 'sqli')).toBe('SQL-injection');
    expect(getWatchdogFamilyTitle(echoT, 'other')).toBe('adminWatchdog.dashboard.families.other');
    expect(getWatchdogFamilyTitle(echoT, 'unknown')).toBe(
      'adminWatchdog.dashboard.families.unknown',
    );
    expect(getWatchdogFamilyTitle(echoT, 'XSS')).toBe('XSS');
  });

  it('names the top attackers table', () => {
    render(
      <WatchdogDashboardAttackers
        attackers={[
          { source: '192.0.2.1', requests: 2, outcomes: {}, banned: false, lastSeenAt: null },
        ]}
        t={echoT}
      />,
    );
    expect(
      screen.getByRole('table', { name: 'adminWatchdog.dashboard.attackers.title' }),
    ).toBeInTheDocument();
  });
});

describe('watchdog glossary', () => {
  it('opens, scrolls to it and moves focus to its title', () => {
    const scrollIntoView = vi.fn();
    render(<WatchdogDashboardGlossary t={echoT} />);
    const glossary = document.querySelector('details') as HTMLDetailsElement;
    glossary.scrollIntoView = scrollIntoView;

    openWatchdogGlossary();

    expect(glossary.open).toBe(true);
    expect(scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(glossary.querySelector('summary'));
  });
});
