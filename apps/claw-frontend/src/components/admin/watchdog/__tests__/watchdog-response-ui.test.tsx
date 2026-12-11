import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogAiPage from '@/app/(portal)/admin/security/watchdog/ai/page';
import AdminSecurityWatchdogBlocksPage from '@/app/(portal)/admin/security/watchdog/blocks/page';
import { WatchdogAlertAi } from '@/components/admin/watchdog/watchdog-alert-ai';

const repo = vi.hoisted(() => ({
  getWatchdogAutoBlock: vi.fn(),
  listWatchdogBlocks: vi.fn(),
  setWatchdogAutoBlock: vi.fn(),
  unblockWatchdogAddress: vi.fn(),
  getWatchdogAi: vi.fn(),
  saveWatchdogAiSettings: vi.fn(),
  getWatchdogAlertAnalysis: vi.fn(),
  analyseWatchdogAlert: vi.fn(),
}));
const t = vi.hoisted(
  () =>
    (key: string, params?: Record<string, string | number>): string =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
);

vi.mock('@/repositories/admin/security-watchdog-response.repository', () => repo);
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t }) }));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/components/admin/watchdog/watchdog-address-link', () => ({
  WatchdogAddressLink: ({ label }: { label: string }) => <span>{label}</span>,
}));

const overview = {
  enabled: true,
  updatedAt: null,
  updatedByUserId: null,
  activeCount: 1,
  blockedLastHour: 1,
  limits: { blockHours: 24, maxActive: 100, maxPerHour: 20, adminProtectionDays: 7 },
  blocker: { state: 'missing', checkedAt: null },
  adminAddressesKnown: true,
  listWriteFailing: false,
};

const block = {
  id: 'block-1',
  address: '203.0.113.7',
  status: 'active',
  kind: 'attack-served',
  reason: '<img src=x onerror=alert(1)>',
  requests: 3,
  createdAt: '2026-12-11T08:00:00.000Z',
  expiresAt: '2026-12-12T08:00:00.000Z',
  endedAt: null,
  endedByUserId: null,
  skipReason: null,
  enforcement: 'waiting',
};

const settings = {
  enabled: false,
  provider: 'GEMINI',
  model: 'gemini-3.1-flash-lite',
  dailyCapUsd: 0.5,
  inputUsdPerMillion: 1,
  outputUsdPerMillion: 5,
};

function show(element: ReactElement): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  repo.getWatchdogAutoBlock.mockResolvedValue(overview);
  repo.listWatchdogBlocks.mockResolvedValue({ active: [block], history: [] });
  repo.setWatchdogAutoBlock.mockResolvedValue(undefined);
  repo.unblockWatchdogAddress.mockResolvedValue(undefined);
  repo.getWatchdogAi.mockResolvedValue({
    settings,
    providers: ['GEMINI', 'OPENAI'],
    today: { spentUsd: 0, calls: 0, maxCalls: 200 },
    analyses: [],
  });
  repo.saveWatchdogAiSettings.mockResolvedValue(undefined);
});

describe('watchdog blocks page', () => {
  it('shows each block, warns when the server cannot apply it, and keeps the reason as text', async () => {
    show(<AdminSecurityWatchdogBlocksPage />);

    expect(await screen.findByText('203.0.113.7')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('adminWatchdog.response.helper.missing');
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('unblocks only after the admin confirms', async () => {
    show(<AdminSecurityWatchdogBlocksPage />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'adminWatchdog.response.unblock: 203.0.113.7' }),
    );
    expect(repo.unblockWatchdogAddress).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'adminWatchdog.response.unblock' }));

    await waitFor(() => expect(repo.unblockWatchdogAddress).toHaveBeenCalledWith('block-1'));
  });

  it('switches automatic blocking off', async () => {
    show(<AdminSecurityWatchdogBlocksPage />);

    await userEvent.click(await screen.findByRole('switch'));

    await waitFor(() => expect(repo.setWatchdogAutoBlock).toHaveBeenCalledWith(false));
  });
});

describe('watchdog AI page', () => {
  it('is off until the admin switches it on and saves', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    const toggle = await screen.findByRole('switch');
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'adminWatchdog.ai.save' }));

    await waitFor(() =>
      expect(repo.saveWatchdogAiSettings).toHaveBeenCalledWith({ ...settings, enabled: true }),
    );
  });

  it('does not offer to save a spend limit above the maximum', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    const cap = await screen.findByLabelText('adminWatchdog.ai.dailyCap');
    await userEvent.clear(cap);
    await userEvent.type(cap, '500');

    expect(screen.getByRole('button', { name: 'adminWatchdog.ai.save' })).toBeDisabled();
  });

  it('says why a spend limit smaller than one analysis cannot be switched on', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    const cap = await screen.findByLabelText('adminWatchdog.ai.dailyCap');
    await userEvent.clear(cap);
    await userEvent.type(cap, '0.02');
    const save = screen.getByRole('button', { name: 'adminWatchdog.ai.save' });
    // Switched off, the number does not matter.
    expect(save).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();

    await userEvent.click(screen.getByRole('switch'));
    expect(save).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('adminWatchdog.ai.capTooSmall|0.03');

    await userEvent.clear(cap);
    await userEvent.type(cap, '0.03');
    expect(save).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('AI section of an alert', () => {
  it('shows nothing while AI analysis is off', async () => {
    repo.getWatchdogAlertAnalysis.mockResolvedValue({ enabled: false, analysis: null });

    show(<WatchdogAlertAi alertId="alert-1" t={t} />);

    await waitFor(() => expect(repo.getWatchdogAlertAnalysis).toHaveBeenCalled());
    expect(screen.queryByText('adminWatchdog.ai.alertTitle')).toBeNull();
  });

  it('asks for an analysis only when the admin presses the button', async () => {
    repo.getWatchdogAlertAnalysis.mockResolvedValue({ enabled: true, analysis: null });
    repo.analyseWatchdogAlert.mockResolvedValue({
      enabled: true,
      analysis: {
        alertId: 'alert-1',
        status: 'done',
        verdict: {
          assessment: 'likely-real',
          confidence: 0.8,
          explanation: 'A scanner.',
          suggestedSteps: ['Check the log.'],
        },
        failure: null,
        model: 'gemini-3.1-flash-lite',
        costUsd: 0.001,
        automatic: false,
        createdAt: '2026-12-11T08:00:00.000Z',
      },
    });

    show(<WatchdogAlertAi alertId="alert-1" t={t} />);
    const button = await screen.findByRole('button', { name: 'adminWatchdog.ai.analyse' });
    expect(repo.analyseWatchdogAlert).not.toHaveBeenCalled();
    await userEvent.click(button);

    expect(await screen.findByText('A scanner.')).toBeInTheDocument();
    expect(repo.analyseWatchdogAlert).toHaveBeenCalledWith('alert-1');
  });
});
