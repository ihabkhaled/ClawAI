import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import PairDevicePage from '@/app/(portal)/agent/pair/page';

/**
 * agent-service sends a headless sign-in to `/agent/pair?code=<user code>`. The page approves or denies that
 * user code, never a pairing link's code.
 */
let query = 'code=ABCD-EFGH';
const approveDeviceCode = vi.fn();
const denyDeviceCode = vi.fn();
const approvePairing = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: (): URLSearchParams => new URLSearchParams(query),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string): string => key }),
}));
vi.mock('@/repositories/agent/pairing.repository', () => ({
  approveDeviceCode: (payload: unknown): unknown => approveDeviceCode(payload),
  denyDeviceCode: (code: string): unknown => denyDeviceCode(code),
  approvePairing: (payload: unknown): unknown => approvePairing(payload),
  denyPairing: vi.fn(),
}));

function renderPage(): void {
  const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  render(<PairDevicePage />, { wrapper });
}

describe('the agent pair page', () => {
  beforeEach(() => {
    query = 'code=ABCD-EFGH';
    approveDeviceCode.mockReset().mockResolvedValue({ deviceId: 'device-1' });
    denyDeviceCode.mockReset().mockResolvedValue({ ok: true });
    approvePairing.mockReset();
  });

  it('approves the typed user code with the chosen scopes', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'agent.connect.approveButton' }));

    await waitFor(() => expect(approveDeviceCode).toHaveBeenCalledTimes(1));
    expect(approveDeviceCode).toHaveBeenCalledWith(
      expect.objectContaining({ userCode: 'ABCD-EFGH', scopes: expect.any(Array) }),
    );
    expect(approvePairing).not.toHaveBeenCalled();
  });

  it('denies the user code', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'agent.connect.denyButton' }));

    await waitFor(() => expect(denyDeviceCode).toHaveBeenCalledWith('ABCD-EFGH'));
  });

  it('shows the code so the person can compare it with the terminal before approving', () => {
    renderPage();

    expect(screen.getByText('agent.connect.codeConfirm')).toBeInTheDocument();
    const code = screen.getByText('ABCD-EFGH');
    expect(code).toHaveAttribute('dir', 'ltr');
  });

  it('asks nothing of the server when the link carries no code', () => {
    query = '';
    renderPage();

    expect(screen.queryByRole('button', { name: 'agent.connect.approveButton' })).toBeNull();
    expect(approveDeviceCode).not.toHaveBeenCalled();
  });
});
