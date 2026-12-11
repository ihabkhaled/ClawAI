import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogRowFlaggingCard } from '@/components/admin/watchdog/watchdog-row-flagging-card';
import { useWatchdogRowFlagging } from '@/hooks/admin/use-watchdog-row-flagging';

const repo = vi.hoisted(() => ({
  getWatchdogRowFlagging: vi.fn(),
  setWatchdogRowFlagging: vi.fn(),
}));
const access = vi.hoisted(() => ({ canManage: true }));
const t = vi.hoisted(
  () =>
    (key: string): string =>
      key,
);

vi.mock('@/repositories/admin/security-watchdog-row-flagging.repository', () => repo);
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t }) }));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ can: () => access.canManage }),
}));

function wrapper({ children }: { children: ReactNode }): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function Harness(): ReactElement {
  const controller = useWatchdogRowFlagging();
  return <WatchdogRowFlaggingCard {...controller} t={t} />;
}

const off = { enabled: false, updatedAt: null, updatedByUserId: null };

beforeEach(() => {
  vi.clearAllMocks();
  access.canManage = true;
  repo.getWatchdogRowFlagging.mockResolvedValue(off);
  repo.setWatchdogRowFlagging.mockResolvedValue(undefined);
});

describe('watchdog row-level flagging switch', () => {
  it('shows the saved value and saves a change', async () => {
    render(<Harness />, { wrapper });
    const toggle = screen.getByRole('switch');
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();

    repo.getWatchdogRowFlagging.mockResolvedValue({ ...off, enabled: true });
    await userEvent.click(toggle);

    expect(repo.setWatchdogRowFlagging).toHaveBeenCalledWith(true);
    await waitFor(() => expect(toggle).toBeChecked());
  });

  it('cannot be changed while the saved value is unknown', async () => {
    repo.getWatchdogRowFlagging.mockRejectedValue(new Error('boom'));
    render(<Harness />, { wrapper });

    expect(await screen.findByText('adminWatchdog.rowFlagging.loadFailed')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeDisabled();
  });

  it('is read-only without the admin permission', async () => {
    access.canManage = false;
    const { result } = renderHook(() => useWatchdogRowFlagging(), { wrapper });
    await waitFor(() => expect(result.current.state.data).not.toBeNull());

    render(<WatchdogRowFlaggingCard {...result.current} t={t} />);

    expect(screen.getByRole('switch')).toBeDisabled();
  });
});
