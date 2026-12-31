import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSecurityWatchdogAiPage from '@/app/(portal)/admin/security/watchdog/ai/page';
import AdminSecurityWatchdogBlocksPage from '@/app/(portal)/admin/security/watchdog/blocks/page';
import { WatchdogAlertAi } from '@/components/admin/watchdog/watchdog-alert-ai';
import { Locale } from '@/enums/locale.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { WATCHDOG_AI_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-ai-translations';
import { ApiClientError } from '@/services/shared/api-client';

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  apiError: vi.fn(),
}));
vi.mock('@/utilities/toast.utility', () => ({ showToast: toast }));

const repo = vi.hoisted(() => ({
  getWatchdogAutoBlock: vi.fn(),
  listWatchdogBlocks: vi.fn(),
  setWatchdogAutoBlock: vi.fn(),
  unblockWatchdogAddress: vi.fn(),
  getWatchdogAi: vi.fn(),
  saveWatchdogAiSettings: vi.fn(),
  getWatchdogAlertAnalysis: vi.fn(),
}));
const catalog = vi.hoisted(() => ({
  useAvailableModels: vi.fn(),
}));
const t = vi.hoisted(
  () =>
    (key: string, params?: Record<string, string | number>): string =>
      params ? `${key}|${Object.values(params).join('|')}` : key,
);

vi.mock('@/repositories/admin/security-watchdog-response.repository', () => repo);
vi.mock('@/hooks/chat/use-available-models', () => catalog);
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t }) }));
vi.mock('@/lib/i18n/use-translation', () => ({ useTranslation: () => ({ t }) }));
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
  canUnblock: true,
  accountsBlockedUntil: '2026-12-18T08:00:00.000Z',
};

const settings = {
  enabled: false,
  provider: 'GEMINI',
  model: 'gemini-flash',
  updatedAt: null,
  updatedByUserId: null,
};

const aiOverview = {
  settings,
  providers: ['GEMINI', 'ANTHROPIC'],
  limits: { callsLastHour: 2, maxCallsPerHour: 30, maxCallsPerMinute: 5 },
  analyses: [],
};

const analysis = {
  alertId: 'alert-1',
  status: 'done',
  verdict: {
    assessment: 'likely-real',
    confidence: 0.8,
    explanation: 'A scanner.',
    suggestedSteps: ['Check the log.'],
  },
  failure: null,
  model: 'gemini-flash',
  automatic: true,
  createdAt: '2026-12-11T08:00:00.000Z',
};

function model(
  provider: string,
  id: string,
  displayName: string,
  capabilities: ModelCapabilityBadge[] = [],
) {
  return { provider, model: id, displayName, capabilities };
}

const GROUPED = [
  {
    provider: 'GEMINI',
    label: 'Google Gemini',
    models: [
      model('GEMINI', 'gemini-flash', 'Gemini Flash'),
      model('GEMINI', 'gemini-painter', 'Gemini Painter', [ModelCapabilityBadge.ImageOutput]),
    ],
  },
  {
    provider: 'ANTHROPIC',
    label: 'Anthropic',
    models: [{ ...model('ANTHROPIC', 'claude-small', 'Claude Small'), isLocked: true }],
  },
  {
    provider: 'OLLAMA',
    label: 'Ollama (Connector)',
    models: [model('OLLAMA', 'gemma4:31b', 'Gemma 4 31B')],
  },
];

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
  repo.getWatchdogAi.mockResolvedValue(aiOverview);
  repo.saveWatchdogAiSettings.mockResolvedValue(aiOverview);
  catalog.useAvailableModels.mockReturnValue({ groupedModels: GROUPED, isLoading: false });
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

  it('offers Unblock on an ended block while its accounts are still blocked, and not after', async () => {
    const ended = { ...block, status: 'expired', enforcement: null };
    repo.listWatchdogBlocks.mockResolvedValue({
      active: [],
      history: [
        ended,
        {
          ...ended,
          id: 'block-2',
          address: '203.0.113.8',
          canUnblock: false,
          accountsBlockedUntil: null,
        },
      ],
    });
    show(<AdminSecurityWatchdogBlocksPage />);

    expect(
      await screen.findByRole('button', { name: 'adminWatchdog.response.unblock: 203.0.113.7' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('adminWatchdog.response.accountsUntil')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /203\.0\.113\.8/ })).toBeNull();
  });

  it('switches automatic blocking off', async () => {
    show(<AdminSecurityWatchdogBlocksPage />);

    await userEvent.click(await screen.findByRole('switch'));

    await waitFor(() => expect(repo.setWatchdogAutoBlock).toHaveBeenCalledWith(false));
  });
});

describe('watchdog AI page', () => {
  const picker = () => screen.findByRole('combobox', { name: 'adminWatchdog.ai.model' });
  const save = () => screen.getByRole('button', { name: 'adminWatchdog.ai.save' });

  it('is off until the admin switches it on and saves', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    const toggle = await screen.findByRole('switch');
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(save());

    await waitFor(() =>
      expect(repo.saveWatchdogAiSettings).toHaveBeenCalledWith({
        enabled: true,
        provider: 'GEMINI',
        model: 'gemini-flash',
      }),
    );
  });

  // rules/71: an admin CHOOSES an existing model, and there is nothing else to type.
  it('renders no text input at all', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    expect(await picker()).toHaveTextContent('Gemini Flash');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(
      document.querySelectorAll('input:not([type="checkbox"]), textarea, [contenteditable="true"]'),
    ).toHaveLength(0);
  });

  it('offers the chat models of the providers the server allows, without media generators', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    await userEvent.click(await picker());

    expect(screen.getByText('Claude Small')).toBeInTheDocument();
    expect(screen.queryByText('Gemini Painter')).toBeNull();
    expect(screen.queryByText('Gemma 4 31B')).toBeNull();
  });

  it('saves provider and model from one choice, even one outside the admin plan', async () => {
    show(<AdminSecurityWatchdogAiPage />);

    await userEvent.click(await picker());
    await userEvent.click(screen.getByText('Claude Small'));
    await userEvent.click(save());

    await waitFor(() =>
      expect(repo.saveWatchdogAiSettings).toHaveBeenCalledWith({
        enabled: false,
        provider: 'ANTHROPIC',
        model: 'claude-small',
      }),
    );
  });

  it('keeps a saved model that is no longer listed, marked, and never respells it', async () => {
    repo.getWatchdogAi.mockResolvedValue({
      ...aiOverview,
      settings: { ...settings, model: 'gemini-retired' },
    });
    show(<AdminSecurityWatchdogAiPage />);

    expect(await picker()).toHaveTextContent('gemini-retired');
    expect(screen.getByText('platformModels.unavailableNote')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(save());

    await waitFor(() =>
      expect(repo.saveWatchdogAiSettings).toHaveBeenCalledWith({
        enabled: true,
        provider: 'GEMINI',
        model: 'gemini-retired',
      }),
    );
  });

  it('marks nothing while the model list cannot be read', async () => {
    catalog.useAvailableModels.mockReturnValue({ groupedModels: [], isLoading: false });
    show(<AdminSecurityWatchdogAiPage />);

    expect(await picker()).toHaveTextContent('gemini-flash');
    expect(screen.getByRole('alert')).toHaveTextContent('platformModels.catalogUnknown');
    expect(screen.queryByText('platformModels.unavailableNote')).toBeNull();
  });

  it.each([
    [400, 'AI_MODEL_UNKNOWN', 'adminWatchdog.ai.error.modelUnknown'],
    [503, 'AI_CATALOG_UNAVAILABLE', 'adminWatchdog.ai.error.catalogUnavailable'],
  ])('says why a save was refused with %i %s', async (status, code, sentence) => {
    repo.saveWatchdogAiSettings.mockRejectedValue(
      new ApiClientError({ message: 'server words', status, code }),
    );
    show(<AdminSecurityWatchdogAiPage />);

    await userEvent.click(await screen.findByRole('switch'));
    await userEvent.click(save());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith({
        title: 'adminWatchdog.ai.saveFailed',
        description: sentence,
      }),
    );
    // The choice stays on screen, so the admin can change it and save again.
    expect(screen.getByRole('switch')).toBeChecked();
  });

  it.each([
    [400, 'INVALID_INPUT'],
    [400, 'INVALID_JSON'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [401, 'SESSION_REVOKED'],
    [403, 'FORBIDDEN'],
    [503, 'AUTH_UNAVAILABLE'],
    [503, 'SESSION_CHECK_UNAVAILABLE'],
    [500, undefined],
  ])('shows no code and no server text for %i %s', async (status, code) => {
    repo.saveWatchdogAiSettings.mockRejectedValue(
      new ApiClientError({ message: 'server words', status, code }),
    );
    show(<AdminSecurityWatchdogAiPage />);

    await userEvent.click(await screen.findByRole('switch'));
    await userEvent.click(save());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith({
        title: 'adminWatchdog.ai.saveFailed',
        description: undefined,
      }),
    );
    expect(toast.apiError).not.toHaveBeenCalled();
  });

  it('has both refusal sentences in every language', () => {
    const english = WATCHDOG_AI_TRANSLATIONS[Locale.EN].error;
    for (const locale of Object.values(Locale)) {
      const { error } = WATCHDOG_AI_TRANSLATIONS[locale];
      for (const key of ['modelUnknown', 'catalogUnavailable'] as const) {
        expect(error[key].length).toBeGreaterThan(0);
        if (locale !== Locale.EN) {
          expect(error[key]).not.toBe(english[key]);
        }
      }
    }
  });

  it('shows the hourly use and no money', async () => {
    repo.getWatchdogAi.mockResolvedValue({ ...aiOverview, analyses: [analysis] });
    show(<AdminSecurityWatchdogAiPage />);

    expect(await screen.findByText('adminWatchdog.ai.usedLastHour|2|30')).toBeInTheDocument();
    expect(screen.getByTestId('watchdog-ai-analysis')).toHaveTextContent('gemini-flash');
    expect(document.body.textContent).not.toContain('$');
  });
});

describe('AI section of an alert', () => {
  it('shows nothing while AI analysis is off', async () => {
    repo.getWatchdogAlertAnalysis.mockResolvedValue({ enabled: false, analysis: null });

    show(<WatchdogAlertAi alertId="alert-1" t={t} />);

    await waitFor(() => expect(repo.getWatchdogAlertAnalysis).toHaveBeenCalled());
    expect(screen.queryByText('adminWatchdog.ai.alertTitle')).toBeNull();
  });

  it('says the analysis is automatic when there is none yet, and offers no button', async () => {
    repo.getWatchdogAlertAnalysis.mockResolvedValue({ enabled: true, analysis: null });

    show(<WatchdogAlertAi alertId="alert-1" t={t} />);

    expect(await screen.findByText('adminWatchdog.ai.automaticPending')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows an existing analysis, also after the feature was switched off', async () => {
    repo.getWatchdogAlertAnalysis.mockResolvedValue({ enabled: false, analysis });

    show(<WatchdogAlertAi alertId="alert-1" t={t} />);

    expect(await screen.findByText('A scanner.')).toBeInTheDocument();
    expect(screen.queryByText('adminWatchdog.ai.automaticPending')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps each bullet on the page side while the step reads its own direction', async () => {
    repo.getWatchdogAlertAnalysis.mockResolvedValue({ enabled: true, analysis });

    show(<WatchdogAlertAi alertId="alert-1" t={t} />);

    const step = await screen.findByText('Check the log.');
    expect(step.tagName).toBe('BDI');
    expect(step).toHaveAttribute('dir', 'ltr');
    expect(step.closest('li')).not.toHaveAttribute('dir');
  });
});
