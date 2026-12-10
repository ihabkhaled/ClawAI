import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogSavedFilters } from '@/components/admin/watchdog/watchdog-saved-filters';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: '' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => '/events',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  params ? `${key}|${Object.values(params).join('|')}` : key;
const NAME = 'adminWatchdog.savedFilters.nameLabel';
const SAVE = 'adminWatchdog.savedFilters.save';
const APPLY = 'adminWatchdog.savedFilters.apply|served';
const REMOVE = 'adminWatchdog.savedFilters.remove|served';

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  nav.search = 'ev_out=served&ev_page=2';
});

describe('WatchdogSavedFilters', () => {
  it('saves the current filters, applies them after a remount, and deletes them', async () => {
    const user = userEvent.setup();
    const first = render(<WatchdogSavedFilters kind={WatchdogTableKind.EVENTS} t={t} />);
    expect(screen.getByRole('button', { name: SAVE })).toBeDisabled();
    await user.click(screen.getByText(/adminWatchdog\.savedFilters\.title/));
    await user.type(screen.getByRole('textbox', { name: NAME }), '  served {Enter}');
    expect(screen.getByRole('button', { name: APPLY })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: NAME })).toHaveValue('');
    first.unmount();

    nav.search = 'ev_q=other';
    render(<WatchdogSavedFilters kind={WatchdogTableKind.EVENTS} t={t} />);
    await user.click(screen.getByText(/adminWatchdog\.savedFilters\.title/));
    await user.click(screen.getByRole('button', { name: APPLY }));
    expect(nav.replace).toHaveBeenCalledWith('/events?ev_out=served', { scroll: false });

    await user.click(screen.getByRole('button', { name: REMOVE }));
    expect(screen.queryByRole('button', { name: APPLY })).not.toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.savedFilters.empty')).toBeInTheDocument();
  });

  it('replaces a filter saved under the same name', async () => {
    const user = userEvent.setup();
    render(<WatchdogSavedFilters kind={WatchdogTableKind.EVENTS} t={t} />);
    await user.click(screen.getByText(/adminWatchdog\.savedFilters\.title/));
    await user.type(screen.getByRole('textbox', { name: NAME }), 'served{Enter}');
    await user.type(screen.getByRole('textbox', { name: NAME }), 'served{Enter}');
    expect(screen.getAllByRole('button', { name: APPLY })).toHaveLength(1);
  });

  it('stops at twenty but still lets an existing name be replaced', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      'claw.watchdog.savedFilters.v1.ev',
      JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ name: `f${i}`, query: '' }))),
    );
    render(<WatchdogSavedFilters kind={WatchdogTableKind.EVENTS} t={t} />);
    await user.click(screen.getByText(/adminWatchdog\.savedFilters\.title/));
    await user.type(screen.getByRole('textbox', { name: NAME }), 'new');
    expect(screen.getByRole('button', { name: SAVE })).toBeDisabled();
    await user.clear(screen.getByRole('textbox', { name: NAME }));
    await user.type(screen.getByRole('textbox', { name: NAME }), 'f3');
    expect(screen.getByRole('button', { name: SAVE })).toBeEnabled();
  });

  it('warns when the browser cannot store', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    render(<WatchdogSavedFilters kind={WatchdogTableKind.EVENTS} t={t} />);
    await user.click(screen.getByText(/adminWatchdog\.savedFilters\.title/));
    await user.type(screen.getByRole('textbox', { name: NAME }), 'x{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('adminWatchdog.savedFilters.storageFailed');
    spy.mockRestore();
  });
});
