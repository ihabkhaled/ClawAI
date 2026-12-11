import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogSignalsPage from '@/app/(portal)/admin/security/watchdog/signals/page';
import { ROUTES } from '@/constants/routes.constants';
import { WATCHDOG_NAV_TABS } from '@/constants/watchdog-explorer.constants';
import { Permission } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { WATCHDOG_SIGNALS_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-signals-translations';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';
import {
  buildWatchdogSignalSections,
  normaliseWatchdogSignals,
} from '@/utilities/watchdog-signals.utility';

const getWatchdogSignals = vi.hoisted(() => vi.fn());
const nav = vi.hoisted(() => ({ replace: vi.fn(), search: '' }));

vi.mock('@/repositories/admin/watchdog-signals.repository', () => ({ getWatchdogSignals }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/admin/security/watchdog/signals',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const body = {
  decoys: [
    {
      at: '2026-01-10T12:00:00.000Z',
      address: '203.0.113.7',
      method: 'GET',
      path: '/backup/env.txt',
      userAgent: 'curl/8',
    },
  ],
  sessions: [],
  accounts: [
    {
      account: 'ja***@example.test',
      failed: 12,
      succeeded: 1,
      addresses: 4,
      lastFailedAt: null,
      lastSucceededAt: null,
    },
  ],
  signInFeed: { lastSuccessAt: null, error: 'the sign-in feed answered 401' },
  secrets: [],
  responseScan: null,
  rateLimits: { budgets: [{ budget: 'chat_send', layer: 'edge', count: 9 }], addresses: [] },
  bots: { classes: [{ botClass: 'fake-crawler', name: '', count: 3 }], names: [], addresses: [] },
  outbound: [],
};

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminSecurityWatchdogSignalsPage />
    </QueryClientProvider>,
  );
}

const section = (id: string): HTMLElement =>
  screen.getByRole('region', { name: `adminWatchdog.signals.sections.${id}.title` });

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = '';
  getWatchdogSignals.mockResolvedValue(normaliseWatchdogSignals(body));
});

describe('watchdog signals page', () => {
  it('shows what was recorded, with a link to the address', async () => {
    renderPage();

    expect(await screen.findByTestId('watchdog-signals')).toBeInTheDocument();
    expect((await screen.findAllByText('GET /backup/env.txt'))[0]).toBeInTheDocument();
    expect(within(section('decoys')).getAllByTestId('watchdog-address-link')[0]).toHaveAttribute(
      'href',
      expect.stringContaining('203.0.113.7'),
    );
    expect(within(section('accounts')).getAllByText('ja***@example.test')[0]).toBeInTheDocument();
    expect(
      within(section('botClasses')).getAllByText('adminWatchdog.signals.botClasses.fake')[0],
    ).toBeInTheDocument();
  });

  it('says when the sign-ins cannot be read instead of showing a quiet table', async () => {
    renderPage();

    await screen.findAllByText('GET /backup/env.txt');
    expect(within(section('accounts')).getByRole('status')).toHaveTextContent(
      'adminWatchdog.signals.notes.feedError|the sign-in feed answered 401',
    );
  });

  it('asks for another window through the address bar', async () => {
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'adminWatchdog.explorer.insights.d7' }),
    );

    expect(getWatchdogSignals).toHaveBeenCalledWith('24h');
    expect(nav.replace.mock.calls[0]?.[0]).toContain('win=7d');
  });

  it('shows the error and a retry when the read fails', async () => {
    getWatchdogSignals.mockRejectedValue(new Error('down'));
    renderPage();

    expect(await screen.findByRole('button', { name: 'common.retry' })).toBeInTheDocument();
  });

  it('is a tab, behind the same permission as the rest of the watchdog', () => {
    expect(WATCHDOG_NAV_TABS.map((tab) => tab.href)).toContain(
      ROUTES.ADMIN_SECURITY_WATCHDOG_SIGNALS,
    );
    expect(requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG_SIGNALS)).toBe(
      requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG),
    );
    expect(requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG)).not.toBe(Permission.CHAT_USE);
  });
});

describe('signals data', () => {
  it('refuses an answer that is not the signals body', () => {
    expect(() => normaliseWatchdogSignals({ message: 'nope' })).toThrow();
  });

  it('has a title, description and column names for every table in every language', () => {
    const sections = buildWatchdogSignalSections(normaliseWatchdogSignals(body), (key) => key);
    for (const locale of Object.values(Locale)) {
      const text = WATCHDOG_SIGNALS_TRANSLATIONS[locale];
      expect(Object.keys(text.sections).sort()).toEqual(sections.map((item) => item.id).sort());
      for (const column of sections.flatMap((item) => item.columns)) {
        expect(Object.keys(text.columns)).toContain(column);
      }
    }
  });

  it('keeps the placeholders in every language', () => {
    for (const locale of Object.values(Locale)) {
      const { notes } = WATCHDOG_SIGNALS_TRANSLATIONS[locale];
      expect(notes.feedError).toContain('{detail}');
      expect(notes.scanLast).toContain('{time}');
      expect(notes.scanLast).toContain('{count}');
    }
  });
});
