import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogAddressPage from '@/app/(portal)/admin/security/watchdog/addresses/[ip]/page';
import AdminSecurityWatchdogAlertsPage from '@/app/(portal)/admin/security/watchdog/alerts/page';
import { ROUTES } from '@/constants/routes.constants';
import { Permission } from '@/enums';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';

const api = vi.hoisted(() => ({ get: vi.fn() }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), search: '', ip: '192.0.2.10' }));

vi.mock('@/services/shared/api-client', () => ({ apiClient: api }));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
  }),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ ip: nav.ip }),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/admin/security/watchdog/alerts',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const profile = {
  address: '192.0.2.10',
  databaseAvailable: false,
  location: null,
  tags: ['known-scanner'],
  firstSeenAt: '2026-12-05T08:00:00.000Z',
  lastSeenAt: null,
  events: 7,
  alertsByKind: [{ value: 'attack-signature', count: 3 }],
  outcomes: [{ value: 'refused-at-edge', count: 7 }],
  bans: [],
  recent: [
    {
      id: 'e1',
      detectedAt: '2026-12-05T08:00:00.000Z',
      kind: 'attack-signature',
      summary: '<script>alert(1)</script>',
      outcome: 'refused-at-edge',
    },
  ],
};

function renderPage(element: ReactElement): HTMLElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>).container;
}

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = '';
  nav.ip = '192.0.2.10';
  api.get.mockResolvedValue({ data: profile });
});

describe('address profile page', () => {
  it('shows the profile and says when no address database is installed', async () => {
    const container = renderPage(<AdminSecurityWatchdogAddressPage />);
    expect(await screen.findByRole('note')).toHaveTextContent(
      'adminWatchdog.address.profile.databaseMissing',
    );
    expect(api.get).toHaveBeenCalledWith('/admin/watchdog/addresses/192.0.2.10');
    expect(screen.getByTestId('watchdog-address-tags')).toHaveTextContent(
      'adminWatchdog.address.tag.knownScanner',
    );
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.queryByText('adminWatchdog.address.profile.country')).toBeNull();
  });

  it('shows country and network when the database is there', async () => {
    api.get.mockResolvedValue({
      data: {
        ...profile,
        databaseAvailable: true,
        location: { country: 'NL', asn: 64500, organisation: 'Example Net' },
      },
    });
    renderPage(<AdminSecurityWatchdogAddressPage />);
    expect(await screen.findByText('Example Net')).toBeInTheDocument();
    expect(screen.getByText('64500')).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('decodes an IPv6 parameter', async () => {
    nav.ip = '2001%3Adb8%3A%3A1';
    renderPage(<AdminSecurityWatchdogAddressPage />);
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/admin/watchdog/addresses/2001%3Adb8%3A%3A1'),
    );
  });

  it('fetches nothing for a value that is not an address', () => {
    nav.ip = 'not-an-address';
    renderPage(<AdminSecurityWatchdogAddressPage />);
    expect(screen.getByText('adminWatchdog.address.profile.invalid')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('offers a retry when the request fails', async () => {
    api.get.mockRejectedValueOnce(new Error('down'));
    renderPage(<AdminSecurityWatchdogAddressPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'common.retry' }));
    expect(await screen.findByRole('note')).toBeInTheDocument();
  });

  it('is gated like the rest of the watchdog', () => {
    expect(requiredPermissionForPath(ROUTES.ADMIN_SECURITY_WATCHDOG_ADDRESS('192.0.2.10'))).toBe(
      Permission.ADMIN_SYSTEM_VIEW,
    );
  });
});

describe('address timeline', () => {
  const listOf = (items: unknown[], totalPages = 1) => ({ data: { items, totalPages } });
  const event = (id: string, at: string) => ({
    id,
    detectedAt: at,
    kind: 'attack-signature',
    outcome: 'refused-at-edge',
    summary: `<img src=x> ${id}`,
  });
  const alert = {
    id: 'a1',
    createdAt: '2026-12-05T07:00:00.000Z',
    source: '192.0.2.10',
    explanation: 'alert one',
  };

  function answer(totalPages: number): void {
    api.get.mockImplementation((url: string) => {
      if (url.includes('/events?')) {
        return Promise.resolve(
          url.includes('page=2')
            ? listOf([event('older', '2026-12-04T00:00:00.000Z')], totalPages)
            : listOf([event('newest', '2026-12-05T08:00:00.000Z')], totalPages),
        );
      }
      if (url.includes('/alerts/search?')) {
        return Promise.resolve(listOf(url.includes('page=2') ? [] : [alert]));
      }
      return Promise.resolve({ data: profile });
    });
  }

  it('asks the events and every alert of exactly this address', async () => {
    answer(1);
    const container = renderPage(<AdminSecurityWatchdogAddressPage />);
    expect(await screen.findAllByTestId('watchdog-timeline-entry')).toHaveLength(2);
    const urls = api.get.mock.calls.map((call) => String(call[0]));
    expect(urls.find((url) => url.includes('/events?'))).toContain('source=192.0.2.10');
    const alerts = urls.find((url) => url.includes('/alerts/search?'));
    expect(alerts).toContain('acknowledged=all');
    expect(alerts).toContain('noise=all');
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByText('adminWatchdog.address.timeline.older')).toBeNull();
  });

  it('loads one page further back on request', async () => {
    answer(2);
    renderPage(<AdminSecurityWatchdogAddressPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'adminWatchdog.address.timeline.older' }),
    );
    expect(await screen.findByText('<img src=x> older')).toBeInTheDocument();
    expect(screen.getByText('alert one')).toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.address.timeline.older')).toBeNull();
  });

  it('says so when there is nothing', async () => {
    api.get.mockImplementation((url: string) =>
      Promise.resolve(url.includes('?') ? listOf([]) : { data: profile }),
    );
    renderPage(<AdminSecurityWatchdogAddressPage />);
    expect(await screen.findByText('adminWatchdog.address.timeline.empty')).toBeInTheDocument();
  });

  it('shows an error with a retry, never an empty timeline', async () => {
    api.get.mockImplementation((url: string) =>
      url.includes('?') ? Promise.reject(new Error('down')) : Promise.resolve({ data: profile }),
    );
    renderPage(<AdminSecurityWatchdogAddressPage />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.address.timeline.empty')).toBeNull();
    answer(1);
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(await screen.findAllByTestId('watchdog-timeline-entry')).toHaveLength(2);
  });
});

describe('alert list noise views', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { items: [], total: 0 } });
  });

  const requested = (): string => String(api.get.mock.calls[0]?.[0]);

  it('hides grouped noise by default', async () => {
    renderPage(<AdminSecurityWatchdogAlertsPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(requested()).toContain('noise=exclude');
  });

  it('asks only for noise on the refused-at-edge view', async () => {
    nav.search = 'noise=only';
    renderPage(<AdminSecurityWatchdogAlertsPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(requested()).toContain('noise=only');
    expect(screen.getByText('adminWatchdog.address.views.refusedNote')).toBeInTheDocument();
  });

  it('puts the chosen view in the URL and goes back to page one', async () => {
    nav.search = 'al_page=3';
    renderPage(<AdminSecurityWatchdogAlertsPage />);
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.address.views.refusedAtEdge' }),
    );
    expect(nav.replace).toHaveBeenCalledWith('/admin/security/watchdog/alerts?noise=only', {
      scroll: false,
    });
  });
});
