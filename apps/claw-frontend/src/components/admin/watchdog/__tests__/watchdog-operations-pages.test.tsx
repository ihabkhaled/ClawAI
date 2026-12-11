import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogOnCallPage from '@/app/(portal)/admin/security/watchdog/on-call/page';
import AdminSecurityWatchdogPosturePage from '@/app/(portal)/admin/security/watchdog/posture/page';
import { ROUTES } from '@/constants/routes.constants';
import {
  WATCHDOG_EVENT_EXPORT_FORMATS,
  WATCHDOG_TABLE_EXPORT_FORMATS,
} from '@/constants/watchdog-explorer.constants';
import {
  WATCHDOG_CVE_VERDICT_LABEL_KEYS,
  WATCHDOG_POSTURE_RULE_LABEL_KEYS,
  WATCHDOG_WATCHER_NAME_LABEL_KEYS,
} from '@/constants/watchdog-operations.constants';
import { Permission } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { SECURITY_WATCHDOG_TRANSLATIONS } from '@/lib/i18n/locales/security-watchdog-translations';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';

const repo = vi.hoisted(() => ({
  getWatchdogOnCall: vi.fn(),
  getWatchdogOpsStatus: vi.fn(),
  getWatchdogPosture: vi.fn(),
}));
const ack = vi.hoisted(() => ({ acknowledgeWatchdogAlert: vi.fn() }));

vi.mock('@/repositories/admin/watchdog-operations.repository', () => repo);
vi.mock('@/repositories/admin/security-watchdog.repository', () => ack);
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
  }),
}));

const watching = { allReporting: true, total: 15, reporting: 15, problems: [] };
const blind = {
  allReporting: false,
  total: 15,
  reporting: 14,
  problems: [
    {
      name: 'exploit-watch',
      state: 'silenced',
      reason: 'heartbeat-stale',
      message: 'Stopped running.',
      lastReportAt: null,
    },
  ],
};
const alert = {
  id: 'alert-1',
  domain: 'LOG',
  severity: 'HIGH',
  explanation: '<img src=x onerror=alert(1)>',
  createdAt: '2026-12-09T10:00:00.000Z',
  kind: 'attack-served',
  outcome: 'served',
};

function renderPage(page: ReactElement): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  ack.acknowledgeWatchdogAlert.mockResolvedValue({ id: 'alert-1' });
});

describe('on-call page', () => {
  it('shows what needs action and acknowledges it with one tap', async () => {
    repo.getWatchdogOnCall.mockResolvedValue({
      watchers: watching,
      alerts: [alert],
      total: 1,
      lastDeployment: null,
    });
    renderPage(<AdminSecurityWatchdogOnCallPage />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'adminWatchdog.alerts.acknowledge' }),
    );

    expect(ack.acknowledgeWatchdogAlert).toHaveBeenCalledWith('alert-1');
    // Attacker text stays text.
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('names the watcher that is not reporting', async () => {
    repo.getWatchdogOnCall.mockResolvedValue({
      watchers: blind,
      alerts: [],
      total: 0,
      lastDeployment: null,
    });
    renderPage(<AdminSecurityWatchdogOnCallPage />);

    expect(
      await screen.findByText('adminWatchdog.operations.watchers.someMissing|14|15'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('adminWatchdog.operations.watchers.jobs.exploit-watch'),
    ).toBeInTheDocument();
  });

  it('never says there is nothing to do when the request failed', async () => {
    repo.getWatchdogOnCall.mockRejectedValue(new Error('down'));
    renderPage(<AdminSecurityWatchdogOnCallPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'adminWatchdog.operations.loadFailed',
    );
    expect(screen.queryByText('adminWatchdog.operations.onCall.nothing')).not.toBeInTheDocument();
  });
});

describe('posture page', () => {
  it('shows the score with the reason for each lost point, and what the jobs found', async () => {
    repo.getWatchdogPosture.mockResolvedValue({
      month: '2026-12',
      isCurrent: true,
      record: {
        computedAt: '2026-12-09T10:00:00.000Z',
        score: 85,
        deductions: [
          { rule: 'attack-succeeded', points: 15, count: 1, examples: ['An example reason'] },
        ],
      },
      history: [
        { month: '2026-12', score: 85 },
        { month: '2026-11', score: 70 },
      ],
    });
    repo.getWatchdogOpsStatus.mockResolvedValue({
      watchers: watching,
      exposure: { hostname: null, report: null },
      exploitWatch: {
        checkedAt: '2026-12-09T10:00:00.000Z',
        rows: [
          {
            cve: 'CVE-2000-0001',
            probeName: 'sample probe',
            requests: 3,
            served: 0,
            verdict: 'affected',
            product: 'sample',
            running: '1.0.0',
          },
        ],
        inventory: { packages: true, images: true },
      },
      deployments: [],
    });
    renderPage(<AdminSecurityWatchdogPosturePage />);

    expect(await screen.findByTestId('watchdog-posture-score')).toHaveTextContent('85');
    expect(
      screen.getByText('adminWatchdog.operations.posture.rules.attack-succeeded'),
    ).toBeInTheDocument();
    expect(screen.getByText('An example reason')).toBeInTheDocument();
    expect(
      await screen.findByText('adminWatchdog.operations.exposure.notConfigured'),
    ).toBeInTheDocument();
    expect(screen.getByText('CVE-2000-0001')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '2026-11 · 70' }));
    expect(repo.getWatchdogPosture).toHaveBeenLastCalledWith('2026-11');
  });
});

describe('operations wiring', () => {
  it('keeps both pages behind the watchdog permission', () => {
    for (const route of [
      ROUTES.ADMIN_SECURITY_WATCHDOG_ON_CALL,
      ROUTES.ADMIN_SECURITY_WATCHDOG_POSTURE,
    ]) {
      expect(requiredPermissionForPath(route)).toBe(
        requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG),
      );
    }
    expect(requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG)).not.toBe(Permission.CHAT_USE);
  });

  it('offers the SIEM formats on top of the table formats', () => {
    expect(WATCHDOG_EVENT_EXPORT_FORMATS).toEqual([
      ...WATCHDOG_TABLE_EXPORT_FORMATS,
      'cef',
      'ocsf',
    ]);
  });

  it.each(Object.values(Locale))('has a real %s string for every label key', (locale) => {
    const dictionary = { adminWatchdog: SECURITY_WATCHDOG_TRANSLATIONS[locale].admin };
    for (const key of [
      ...Object.values(WATCHDOG_WATCHER_NAME_LABEL_KEYS),
      ...Object.values(WATCHDOG_POSTURE_RULE_LABEL_KEYS),
      ...Object.values(WATCHDOG_CVE_VERDICT_LABEL_KEYS),
    ]) {
      const value = key
        .split('.')
        .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], dictionary);
      expect(typeof value, key).toBe('string');
    }
  });
});
