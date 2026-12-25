import { ClientSurface } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { PresenceSummaryCards } from '@/components/admin/presence-summary-cards';
import { UserClientPresenceList } from '@/components/admin/user-client-presence-list';
import { UserFilters } from '@/components/admin/user-filters';
import { ClientBadges } from '@/components/common/client-badges';
import { ClientSplitTable } from '@/components/common/client-split-table';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key} ${JSON.stringify(params)}`;

const recent = new Date(Date.now() - 60_000).toISOString();
const old = new Date(Date.now() - 3 * 86_400_000).toISOString();

describe('admin presence by app', () => {
  it('shows how many are online on each app', () => {
    render(
      <PresenceSummaryCards
        summary={{
          onlineNow: 5,
          active24h: 9,
          bannedNow: 0,
          onlineByClient: { WEB: 3, VSCODE: 2, CLI: 1, UNKNOWN: 0 },
        }}
        activeFilter={null}
        onSelectFilter={vi.fn()}
        t={t}
      />,
    );

    const byApp = screen.getByTestId('presence-by-client');
    expect(byApp).toHaveTextContent('clientSurface.labels.WEB: 3');
    expect(byApp).toHaveTextContent('clientSurface.labels.VSCODE: 2');
    expect(byApp).toHaveTextContent('clientSurface.labels.CLI: 1');
  });

  it('offers a filter by the app a user is online on', async () => {
    const setClientFilter = vi.fn();
    render(
      <UserFilters
        t={t}
        plans={[]}
        search=""
        setSearch={vi.fn()}
        roleFilter=""
        setRoleFilter={vi.fn()}
        statusFilter=""
        setStatusFilter={vi.fn()}
        planFilter=""
        setPlanFilter={vi.fn()}
        verificationFilter=""
        setVerificationFilter={vi.fn()}
        clientFilter=""
        setClientFilter={setClientFilter}
      />,
    );

    await userEvent.click(screen.getByRole('combobox', { name: 'clientSurface.filterLabel' }));
    await userEvent.click(screen.getByRole('option', { name: 'clientSurface.labels.VSCODE' }));

    expect(setClientFilter).toHaveBeenCalledWith(ClientSurface.VSCODE);
  });

  it('lists every app an account used, which are online and when each was last seen', () => {
    render(
      <UserClientPresenceList
        presence={[
          { client: ClientSurface.VSCODE, lastSeenAt: recent },
          { client: ClientSurface.WEB, lastSeenAt: old },
        ]}
        locale="en"
        t={t}
      />,
    );

    expect(screen.getByTestId('client-presence-VSCODE')).toHaveTextContent(
      'clientSurface.detailAppOnline',
    );
    expect(screen.getByTestId('client-presence-WEB')).toHaveTextContent(
      'clientSurface.detailAppLastSeen',
    );
  });

  it('says so when no app has been recorded yet', () => {
    render(<UserClientPresenceList presence={[]} locale="en" t={t} />);

    expect(screen.getByText('clientSurface.detailAppsNone')).toBeInTheDocument();
  });
});

// A rolling deploy can put this build in front of an auth-service without the
// per-app fields: the screens must draw, not crash.
describe('online app badges in a narrow table cell', () => {
  it('keeps each app name on one line', () => {
    render(<ClientBadges clients={[ClientSurface.CLI]} t={t} />);

    expect(screen.getByText('clientSurface.labels.CLI')).toHaveClass('whitespace-nowrap');
  });
});

describe('an older auth-service answer', () => {
  it('draws no badges when the row has no online apps field', () => {
    const { container } = render(<ClientBadges clients={undefined} t={t} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('says nothing was recorded when a breakdown has no app split', () => {
    render(<ClientSplitTable locale="en" lines={undefined} t={t} />);

    expect(screen.getByText('clientSurface.splitEmpty')).toBeInTheDocument();
  });
});
