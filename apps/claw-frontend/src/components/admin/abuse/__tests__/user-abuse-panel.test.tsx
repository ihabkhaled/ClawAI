import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserAbusePanel } from '@/components/admin/abuse/user-abuse-panel';
import { AbuseSuspensionState } from '@/enums/abuse-suspension-state.enum';
import type { UserAbuseView } from '@/types/admin-abuse.types';

const mocks = vi.hoisted(() => ({ getAbuse: vi.fn() }));

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/repositories/admin/user-abuse.repository', () => ({
  userAbuseRepository: { getAbuse: mocks.getAbuse },
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}|${JSON.stringify(params)}`;

const EMPTY: UserAbuseView = {
  autoSuspendEnabled: true,
  suspensions: [],
  signals: [],
  bannedDeviceSignins: 0,
  tokenReuseEvents: 0,
};

const FULL: UserAbuseView = {
  autoSuspendEnabled: true,
  suspensions: [
    {
      id: 's3',
      level: 3,
      reasonCode: 'RATE_LIMIT_TRIPPED',
      evidence: { SSRF_REFUSED: 2, RATE_LIMIT_TRIPPED: 312 },
      startedAt: '2026-11-28T10:00:00.000Z',
      endsAt: '2026-12-05T10:00:00.000Z',
      liftedAt: null,
      liftedByUserId: null,
      active: true,
    },
    {
      id: 's2',
      level: 2,
      reasonCode: 'FORBIDDEN_PROBE',
      evidence: { FORBIDDEN_PROBE: 200 },
      startedAt: '2026-11-20T10:00:00.000Z',
      endsAt: '2026-11-21T10:00:00.000Z',
      liftedAt: '2026-11-20T11:30:00.000Z',
      liftedByUserId: 'admin-42',
      active: false,
    },
    {
      id: 's1',
      level: 1,
      reasonCode: 'SOMETHING_NEW',
      evidence: {},
      startedAt: '2026-11-01T10:00:00.000Z',
      endsAt: '2026-11-01T11:00:00.000Z',
      liftedAt: null,
      liftedByUserId: null,
      active: false,
    },
  ],
  signals: [
    {
      code: 'RATE_LIMIT_TRIPPED',
      source: 'auth.http',
      count: 312,
      counted: true,
      bucketStart: '2026-11-28T09:59:00.000Z',
    },
    {
      code: 'TOKEN_REUSE',
      source: 'auth.refresh',
      count: 1,
      counted: false,
      bucketStart: '2026-11-27T09:00:00.000Z',
    },
  ],
  bannedDeviceSignins: 2,
  tokenReuseEvents: 1,
};

function renderPanel(userId = 'u1'): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <UserAbusePanel userId={userId} locale="en" t={t} />
    </QueryClientProvider>,
  );
}

const date = (iso: string): string => new Date(iso).toLocaleString('en');

describe('UserAbusePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks for the account shown and lists each suspension with step, state, reason and dates', async () => {
    mocks.getAbuse.mockResolvedValue(FULL);
    renderPanel('user-7');
    const running = await screen.findByTestId('abuse-suspension-s3');
    expect(mocks.getAbuse).toHaveBeenCalledWith('user-7');

    expect(within(running).getByText('adminAbuse.history.step|{"level":3}')).toBeInTheDocument();
    expect(within(running).getByTestId('abuse-suspension-state')).toHaveAttribute(
      'data-state',
      AbuseSuspensionState.ACTIVE,
    );
    expect(
      within(running).getByText('adminAbuse.history.codes.RATE_LIMIT_TRIPPED'),
    ).toBeInTheDocument();
    expect(
      within(running).getByText(
        `adminAbuse.history.period|${JSON.stringify({
          start: date('2026-11-28T10:00:00.000Z'),
          end: date('2026-12-05T10:00:00.000Z'),
        })}`,
      ),
    ).toBeInTheDocument();
    expect(within(running).queryByTestId('abuse-suspension-lifted')).not.toBeInTheDocument();
    // Evidence: counts only, known codes in a stable order.
    expect(running).toHaveTextContent(
      'adminAbuse.history.evidenceItem|{"signal":"adminAbuse.history.codes.RATE_LIMIT_TRIPPED","count":312} · adminAbuse.history.evidenceItem|{"signal":"adminAbuse.history.codes.SSRF_REFUSED","count":2}',
    );
  });

  it('says who lifted a suspension and when, and marks one that ran out as served', async () => {
    mocks.getAbuse.mockResolvedValue(FULL);
    renderPanel();
    const lifted = await screen.findByTestId('abuse-suspension-s2');
    expect(within(lifted).getByTestId('abuse-suspension-state')).toHaveAttribute(
      'data-state',
      AbuseSuspensionState.LIFTED,
    );
    expect(within(lifted).getByTestId('abuse-suspension-lifted')).toHaveTextContent(
      `adminAbuse.history.liftedOnBy|${JSON.stringify({
        date: date('2026-11-20T11:30:00.000Z'),
        user: 'admin-42',
      })}`,
    );

    const served = screen.getByTestId('abuse-suspension-s1');
    expect(within(served).getByTestId('abuse-suspension-state')).toHaveAttribute(
      'data-state',
      AbuseSuspensionState.SERVED,
    );
    // An audit trail never drops what the server recorded.
    expect(within(served).getByText('SOMETHING_NEW')).toBeInTheDocument();
  });

  it('lists recent signals with source, count, time and whether they can suspend', async () => {
    mocks.getAbuse.mockResolvedValue(FULL);
    renderPanel();
    await screen.findByTestId('user-abuse-signals');
    const [first, second] = screen.getAllByTestId('abuse-signal');

    expect(first).toHaveTextContent('adminAbuse.history.codes.RATE_LIMIT_TRIPPED');
    expect(first).toHaveTextContent('adminAbuse.history.counted');
    expect(first).toHaveTextContent(
      `adminAbuse.history.signalDetail|${JSON.stringify({
        count: 312,
        source: 'auth.http',
        date: date('2026-11-28T09:59:00.000Z'),
      })}`,
    );
    expect(second).toHaveTextContent('adminAbuse.history.codes.TOKEN_REUSE');
    expect(second).toHaveTextContent('adminAbuse.history.flagOnly');
    expect(screen.getByTestId('user-abuse-banned-device')).toHaveTextContent(
      'adminAbuse.history.bannedDeviceSignins|{"count":2}',
    );
    expect(screen.getByTestId('user-abuse-token-reuse')).toHaveTextContent(
      'adminAbuse.history.tokenReuseEvents|{"count":1}',
    );
    expect(screen.queryByTestId('user-abuse-switched-off')).not.toBeInTheDocument();
  });

  it('shows an empty state for an account with nothing recorded', async () => {
    mocks.getAbuse.mockResolvedValue(EMPTY);
    renderPanel();
    expect(await screen.findByTestId('user-abuse-empty')).toHaveTextContent(
      'adminAbuse.history.empty',
    );
    expect(screen.queryByTestId('user-abuse-suspensions')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-abuse-signals')).not.toBeInTheDocument();
  });

  it('names the empty half when only one list has rows', async () => {
    mocks.getAbuse.mockResolvedValue({ ...EMPTY, signals: FULL.signals });
    renderPanel();
    expect(await screen.findByTestId('user-abuse-no-suspensions')).toHaveTextContent(
      'adminAbuse.history.noSuspensions',
    );
    expect(screen.getAllByTestId('abuse-signal')).toHaveLength(2);
    expect(screen.queryByTestId('user-abuse-banned-device')).not.toBeInTheDocument();
  });

  it.each([
    ['with history', { ...FULL, autoSuspendEnabled: false }],
    ['with nothing recorded', { ...EMPTY, autoSuspendEnabled: false }],
  ])('says automatic suspension is off, %s', async (_label, view) => {
    mocks.getAbuse.mockResolvedValue(view);
    renderPanel();
    expect(await screen.findByTestId('user-abuse-switched-off')).toHaveTextContent(
      'adminAbuse.history.switchedOff',
    );
  });

  it('shows a loading state while the history is on its way', () => {
    mocks.getAbuse.mockReturnValue(new Promise(() => undefined));
    renderPanel();
    expect(screen.getByRole('status')).toHaveTextContent('adminAbuse.history.loading');
  });

  it('offers a retry when the lookup fails, and never shows the server message', async () => {
    mocks.getAbuse.mockRejectedValueOnce(new Error('Internal: relation abuse_signals missing'));
    renderPanel();
    expect(await screen.findByText('adminAbuse.history.loadFailed')).toBeInTheDocument();
    expect(screen.queryByText(/relation abuse_signals/u)).not.toBeInTheDocument();
    mocks.getAbuse.mockResolvedValue(EMPTY);
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(await screen.findByTestId('user-abuse-empty')).toBeInTheDocument();
  });

  it('has no control that changes anything (lifting stays the existing Unban button)', async () => {
    mocks.getAbuse.mockResolvedValue(FULL);
    renderPanel();
    await screen.findByTestId('user-abuse-history');
    expect(within(screen.getByTestId('user-abuse-panel')).queryAllByRole('button')).toHaveLength(0);
  });
});
