import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogAlertDetail } from '@/components/admin/watchdog/watchdog-alert-detail';
import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogEventsTable } from '@/components/admin/watchdog/watchdog-events-table';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { WATCHDOG_OUTCOME_LABEL_KEYS } from '@/constants/watchdog-attack.constants';
import { WatchdogAttackOutcome } from '@/enums/watchdog-attack-outcome.enum';
import { WatchdogAttackResult } from '@/enums/watchdog-attack-result.enum';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type {
  WatchdogAlertDetailController,
  WatchdogAlertDetailData,
} from '@/types/watchdog-attack.types';
import { buildWatchdogLogSearchCommand } from '@/utilities/watchdog-alert-detail.utility';
import {
  buildWatchdogOutcomeTiles,
  getWatchdogAttackResult,
} from '@/utilities/watchdog-attack-outcome.utility';

import { echoT, makeControls, makeEventsView, sampleEvent } from './watchdog-explorer.fixtures';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
// Triage fetches its own data; it has its own test (watchdog-triage.test.tsx).
vi.mock('@/components/admin/watchdog/watchdog-alert-triage', () => ({
  WatchdogAlertTriage: () => null,
}));
// The AI section fetches its own data; it has its own test (watchdog-response-ui.test.tsx).
vi.mock('@/components/admin/watchdog/watchdog-alert-ai', () => ({
  WatchdogAlertAi: () => null,
}));

const HOSTILE = '/<script>alert(1)</script>?q=<img src=x onerror=alert(2)>';

const alert: WatchdogAlert = {
  id: 'alert-1',
  domain: WatchdogDomain.NGINX,
  severity: WatchdogSeverity.HIGH,
  explanation: 'A scanner asked for /.env.',
  createdAt: '2026-12-05T08:00:00.000Z',
  source: '203.0.113.7',
  kind: 'nginx-scan',
  outcome: WatchdogAttackOutcome.SERVED,
  outcomeCounts: { served: 2, 'not-found': 5 },
};

const full: WatchdogAlertDetailData = {
  alert,
  evidence: {
    method: 'GET',
    path: HOSTILE,
    status: 200,
    bytesSent: 512,
    userAgent: '<b>curl</b>',
    referer: 'javascript:alert(3)',
    logFile: '/var/log/nginx/access.log',
    line: `203.0.113.7 "GET ${HOSTILE}" 200`,
    matches: [{ category: 'secret-file', part: 'path', pattern: '.env' }],
  },
  guidance: {
    title: 'Secret file probe',
    meaning: 'Someone looked for secrets.',
    falsePositives: 'Your own scanner.',
    check: 'What was returned.',
    escalate: 'If it was a real file.',
  },
  context: {
    windowHours: 24,
    relatedAlerts: 3,
    relatedEvents: 40,
    bans: [{ at: '2026-12-05T08:05:00.000Z', jail: 'claw-nginx-scan' }],
    signedInAt: '2026-12-05T07:00:00.000Z',
    adminAccessAt: '2026-12-05T07:10:00.000Z',
  },
};

function controller(
  overrides: Partial<WatchdogAlertDetailController> = {},
): WatchdogAlertDetailController {
  return {
    data: full,
    isLoading: false,
    isError: false,
    error: null,
    retry: vi.fn(),
    copy: vi.fn(),
    ...overrides,
  };
}

function renderDetail(detail: WatchdogAlertDetailController, row: WatchdogAlert = alert) {
  return render(<WatchdogAlertDetail alert={row} id="panel" detail={detail} t={echoT} />);
}

describe('getWatchdogAttackResult', () => {
  it('lets a successful kind win even when the outcome was refused', () => {
    expect(getWatchdogAttackResult('attack-served', 'refused')).toBe(
      WatchdogAttackResult.SUCCEEDED,
    );
    expect(getWatchdogAttackResult('secret-leaked', 'not-found')).toBe(
      WatchdogAttackResult.SUCCEEDED,
    );
  });

  it('reads a joined kind and succeeds on any part', () => {
    expect(getWatchdogAttackResult('attack-served+admin-probe', null)).toBe(
      WatchdogAttackResult.SUCCEEDED,
    );
    expect(getWatchdogAttackResult('admin-probe+probe-succeeded', 'server-error')).toBe(
      WatchdogAttackResult.SUCCEEDED,
    );
  });

  it.each(['refused', 'not-found', 'redirected'])(
    'fails on the no-content outcome %s',
    (outcome) => {
      expect(getWatchdogAttackResult('nginx-scan', outcome)).toBe(WatchdogAttackResult.FAILED);
    },
  );

  it.each(['served', 'server-error', 'unknown', 'teleported'])(
    'cannot prove anything for %s',
    (outcome) => {
      expect(getWatchdogAttackResult('nginx-scan', outcome)).toBe(
        WatchdogAttackResult.CANNOT_PROVE,
      );
    },
  );

  it.each([null, undefined, ''])(
    'returns null for the outcome %j with no success kind',
    (outcome) => {
      expect(getWatchdogAttackResult('nginx-scan', outcome)).toBeNull();
      expect(getWatchdogAttackResult(null, outcome)).toBeNull();
    },
  );

  it('still succeeds on a success kind when there is no outcome at all', () => {
    expect(getWatchdogAttackResult('credential-attack-succeeded', null)).toBe(
      WatchdogAttackResult.SUCCEEDED,
    );
  });
});

describe('WatchdogOutcomePill', () => {
  it.each(Object.values(WatchdogAttackOutcome))('writes %s as words', (outcome) => {
    render(<WatchdogOutcomePill outcome={outcome} t={echoT} />);
    expect(screen.getByTestId('watchdog-outcome-pill')).toHaveTextContent(
      WATCHDOG_OUTCOME_LABEL_KEYS[outcome],
    );
  });

  it.each([
    [WatchdogAttackOutcome.SERVED, 'bg-destructive'],
    [WatchdogAttackOutcome.SERVER_ERROR, 'bg-warning-surface'],
    [WatchdogAttackOutcome.UNKNOWN, 'bg-warning-surface'],
    [WatchdogAttackOutcome.REFUSED, 'bg-secondary'],
    [WatchdogAttackOutcome.NOT_FOUND, 'bg-secondary'],
  ])('gives %s its tone', (outcome, tone) => {
    render(<WatchdogOutcomePill outcome={outcome} t={echoT} />);
    const pill = screen.getByTestId('watchdog-outcome-pill');
    expect(pill.className).toContain(tone);
    expect(pill.className).not.toContain('success');
  });

  it.each([null, undefined, ''])('renders nothing for %s', (outcome) => {
    const { container } = render(<WatchdogOutcomePill outcome={outcome} t={echoT} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('prints a word it does not know as it came, as a warning', () => {
    render(<WatchdogOutcomePill outcome="teleported" t={echoT} />);
    const pill = screen.getByTestId('watchdog-outcome-pill');
    expect(pill).toHaveTextContent('teleported');
    expect(pill.className).toContain('bg-warning-surface');
  });

  it.each([
    [
      WatchdogAttackResult.SUCCEEDED,
      'bg-destructive',
      'attack-served',
      WatchdogAttackOutcome.REFUSED,
    ],
    [WatchdogAttackResult.FAILED, 'bg-secondary', null, WatchdogAttackOutcome.REFUSED],
    [WatchdogAttackResult.CANNOT_PROVE, 'bg-warning-surface', null, WatchdogAttackOutcome.SERVED],
  ])(
    'puts the result badge %s first, with its reason as the title',
    (result, tone, kind, outcome) => {
      render(<WatchdogOutcomePill outcome={outcome} kind={kind} t={echoT} />);
      const badge = screen.getByTestId('watchdog-result-pill');
      expect(badge).toHaveAttribute('data-result', result);
      expect(badge).toHaveAttribute('title');
      expect(badge.className).toContain(tone);
    },
  );

  it('shows the result badge for a success kind with no outcome', () => {
    const { container } = render(
      <WatchdogOutcomePill outcome={null} kind="attack-served+admin-probe" t={echoT} />,
    );
    const pill = within(container).getByTestId('watchdog-result-pill');
    expect(pill).toHaveAttribute('data-result', WatchdogAttackResult.SUCCEEDED);
    expect(pill).toHaveAttribute('title');
    expect(within(container).queryByTestId('watchdog-outcome-pill')).not.toBeInTheDocument();
  });

  it('renders nothing at all when there is neither a success kind nor an outcome', () => {
    const { container } = render(
      <WatchdogOutcomePill outcome={null} kind="nginx-scan" t={echoT} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('outcome on rows and the filter', () => {
  const rowProps = {
    onAcknowledge: vi.fn(),
    isAcknowledging: false,
    disabled: false,
    t: echoT,
  };

  it('shows the pill on an alert row only when an outcome was recorded', () => {
    const { rerender } = render(<WatchdogAlertRow {...rowProps} alert={alert} />);
    expect(screen.getByTestId('watchdog-outcome-pill')).toHaveTextContent(
      'adminWatchdog.attack.outcome.served',
    );
    rerender(<WatchdogAlertRow {...rowProps} alert={{ ...alert, outcome: null }} />);
    expect(screen.queryByTestId('watchdog-outcome-pill')).not.toBeInTheDocument();
  });

  it('shows the pill on an event row and filters by outcome', async () => {
    const controls = makeControls({ toggleFilter: vi.fn() });
    const view = makeEventsView({
      controls,
      rows: [{ ...sampleEvent, outcome: 'rate-limited' }],
      facets: { [WatchdogFilterField.OUTCOME]: [{ value: 'served', count: 4 }] },
    });
    render(<WatchdogEventsTable view={view} t={echoT} />);
    expect(
      within(screen.getByTestId('watchdog-event-row')).getByTestId('watchdog-outcome-pill'),
    ).toHaveTextContent('adminWatchdog.attack.outcome.rateLimited');
    const filter = screen.getByTestId('watchdog-filter-outcome');
    await userEvent.click(within(filter).getByLabelText('adminWatchdog.attack.outcome.served'));
    expect(controls.toggleFilter).toHaveBeenCalledWith(WatchdogFilterField.OUTCOME, 'served');
  });
});

describe('overview outcome numbers', () => {
  const since = '2026-12-05T00:00:00.000Z';

  it('adds the no-content outcomes as refused and keeps served apart', () => {
    const tiles = buildWatchdogOutcomeTiles(
      [
        { value: 'refused-at-edge', count: 1 },
        { value: 'rate-limited', count: 2 },
        { value: 'refused', count: 3 },
        { value: 'not-found', count: 4 },
        { value: 'redirected', count: 5 },
        { value: 'served', count: 6 },
      ],
      since,
    );
    expect(tiles.map(({ group, count }) => [group, count])).toEqual([
      ['refused', 15],
      ['served', 6],
    ]);
    expect(new URL(tiles[1]?.href ?? '', 'http://x').searchParams.get('ev_out')).toBe('served');
  });

  it('adds "needs review" when anything is unknown or failed', () => {
    const tiles = buildWatchdogOutcomeTiles(
      [
        { value: 'unknown', count: 1 },
        { value: 'server-error', count: 2 },
      ],
      since,
    );
    expect(tiles.map(({ group, count }) => [group, count])).toEqual([
      ['refused', 0],
      ['served', 0],
      ['review', 3],
    ]);
    expect(new URL(tiles[2]?.href ?? '', 'http://x').searchParams.get('ev_out')).toBe(
      'server-error,unknown',
    );
  });
});

describe('WatchdogAlertDetail', () => {
  it('shows every section, the outcome sentence and the context', () => {
    renderDetail(controller());
    for (const section of ['who', 'what', 'outcome', 'history', 'context', 'guidance']) {
      expect(
        screen.getByRole('heading', { name: `adminWatchdog.attack.detail.${section}` }),
      ).toBeInTheDocument();
    }
    expect(screen.getByText('adminWatchdog.attack.meaning.served')).toBeInTheDocument();
    expect(screen.getByText('200')).toBeInTheDocument();
    expect(screen.getByText('512')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-alert-signed-in')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-alert-admin-access')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.attack.context.relatedEvents|40')).toBeInTheDocument();
    expect(screen.getByText(/attack\.context\.ban\|/)).toHaveTextContent('claw-nginx-scan');
    expect(screen.getByText('Someone looked for secrets.')).toHaveAttribute('dir', 'auto');
  });

  it('renders attacker text literally, wrapping, never as markup', () => {
    renderDetail(controller());
    const panel = screen.getByTestId('watchdog-alert-detail');
    expect(panel.querySelector('script, img, b')).toBeNull();
    const path = screen.getByText(HOSTILE);
    expect(path.className).toContain('break-all');
    expect(screen.getByText('<b>curl</b>')).toBeInTheDocument();
    expect(screen.getByText('javascript:alert(3)').closest('a')).toBeNull();
  });

  it('copies the JSON and both commands, and links to the events of the source', async () => {
    const copy = vi.fn();
    renderDetail(controller({ copy }));
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.attack.actions.copyJson' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.attack.actions.copyBanCommand' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.attack.actions.copyLogCommand' }),
    );
    expect(JSON.parse(copy.mock.calls[0]?.[0] as string)).toEqual(full);
    expect(copy.mock.calls[1]?.[0]).toBe('sudo fail2ban-client status claw-nginx-scan');
    expect(copy.mock.calls[2]?.[0]).toBe(
      "sudo grep -F -- '203.0.113.7' /var/log/claw-nginx/access.log",
    );
    const link = screen.getByRole('link', { name: 'adminWatchdog.attack.actions.openEvents' });
    expect(link.getAttribute('href')).toContain('ev_src=203.0.113.7');
  });

  it('survives an old alert with no evidence, guidance, context or outcome', () => {
    const old: WatchdogAlert = {
      id: 'alert-1',
      domain: WatchdogDomain.CERT,
      severity: WatchdogSeverity.LOW,
      explanation: 'Old.',
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    renderDetail(
      controller({ data: { alert: old, evidence: null, guidance: null, context: null } }),
      old,
    );
    expect(screen.getByText('adminWatchdog.attack.detail.noEvidence')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.attack.detail.noOutcome')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.attack.context.unavailable')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.attack.guidance.none')).toBeInTheDocument();
    expect(screen.queryByTestId('watchdog-outcome-pill')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'adminWatchdog.attack.actions.copyLogCommand' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the history on screen while loading', () => {
    renderDetail(controller({ data: null, isLoading: true }));
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('nginx-scan')).toBeInTheDocument();
  });

  it('says when the detail failed and retries', async () => {
    const retry = vi.fn();
    renderDetail(controller({ data: null, isError: true, retry }));
    expect(screen.getByRole('alert')).toHaveTextContent('adminWatchdog.attack.detail.failed');
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('never shows the detail of another alert', () => {
    renderDetail(controller(), { ...alert, id: 'alert-2' });
    expect(screen.queryByText(HOSTILE)).not.toBeInTheDocument();
  });
});

describe('buildWatchdogLogSearchCommand', () => {
  it.each(['203.0.113.7', '2001:db8::1'])('builds the command for %s', (source) => {
    expect(buildWatchdogLogSearchCommand(source)).toContain(`'${source}'`);
  });

  it.each([
    null,
    '',
    "1.2.3.4'; rm -rf /",
    '$(id)',
    'host.example.com',
    '1.2.3.4\n',
    'a'.repeat(46),
  ])('refuses %j', (source) => {
    expect(buildWatchdogLogSearchCommand(source)).toBeNull();
  });
});

describe('WatchdogOutcomePill result safety', () => {
  it('keeps a success result when no outcome was recorded', () => {
    render(<WatchdogOutcomePill outcome={null} kind="secret-leaked" t={echoT} />);
    expect(screen.getByTestId('watchdog-result-pill')).toHaveAttribute(
      'data-result',
      WatchdogAttackResult.SUCCEEDED,
    );
  });

  it('gives no result for a total over many events', () => {
    render(
      <WatchdogOutcomePill outcome={WatchdogAttackOutcome.REFUSED} withResult={false} t={echoT} />,
    );
    expect(screen.queryByTestId('watchdog-result-pill')).toBeNull();
  });
});
