// The admin view of platform speech-to-text costs: the real page, hook, tables and dictionary, with
// only the HTTP repository faked.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminSpeechCostsPage from '@/app/(portal)/admin/speech-costs/page';
import type * as LocaleModule from '@/enums/locale.enum';
import type * as TranslationsModule from '@/lib/i18n/translations';
import { speechCostAdminRepository } from '@/repositories/admin/speech-cost-admin.repository';
import type { SpeechCostReport, SpeechCostTotals } from '@/types/speech-cost.types';

vi.mock('@/lib/i18n', async () => {
  const { getTranslation } =
    await vi.importActual<typeof TranslationsModule>('@/lib/i18n/translations');
  const { Locale } = await vi.importActual<typeof LocaleModule>('@/enums/locale.enum');
  return {
    useTranslation: () => ({
      locale: 'en',
      t: (key: string, params?: Record<string, string | number>) =>
        getTranslation(Locale.EN, key, params),
    }),
  };
});
vi.mock('@/repositories/admin/speech-cost-admin.repository', () => ({
  speechCostAdminRepository: { getReport: vi.fn() },
}));

const getReport = vi.mocked(speechCostAdminRepository.getReport);

const totals = (patch: Partial<SpeechCostTotals> = {}): SpeechCostTotals => ({
  calls: 20,
  costMicroUsd: 1_250_000,
  unknownCostCalls: 1,
  audioSeconds: 600,
  failedCalls: 11,
  cutOffCalls: 2,
  blockedCalls: 3,
  undeliveredCalls: 4,
  estimatedCalls: 6,
  estimatedCostMicroUsd: 600_000,
  ...patch,
});

const report: SpeechCostReport = {
  days: 30,
  since: '2026-11-02T00:00:00.000Z',
  totals: totals(),
  byDay: [{ day: '2026-12-01', ...totals() }],
  byProvider: [{ provider: 'GEMINI', ...totals() }],
  byModel: [{ provider: 'GEMINI', model: 'gemini-2.5-flash-lite', ...totals() }],
  bySource: [
    { source: 'LIVE_INTELLIGENCE', ...totals() },
    { source: 'SOMETHING_NEW', ...totals({ calls: 1 }) },
  ],
};

const renderPage = (): void => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminSpeechCostsPage />
    </QueryClientProvider>,
  );
};

describe('AdminSpeechCostsPage', () => {
  beforeEach(() => {
    getReport.mockReset();
  });

  it('shows the totals, with the estimated part and the unknown costs named', async () => {
    getReport.mockResolvedValue(report);
    renderPage();

    const cards = await screen.findByTestId('admin-speech-cost-totals');
    expect(getReport).toHaveBeenCalledWith(30);
    expect(within(cards).getByText('$1.25')).toBeInTheDocument();
    for (const label of ['Platform cost', 'Calls', 'Cut off', 'Blocked', 'Other failed']) {
      expect(within(cards).getByText(label)).toBeInTheDocument();
    }
    expect(within(cards).getByText('Reply never received')).toBeInTheDocument();
    expect(within(cards).getByText('$0.60 of the total is estimated')).toBeInTheDocument();
    expect(within(cards).getByText('Calls with no known cost: 1')).toBeInTheDocument();
  });

  it('breaks them down by day, source, provider and model', async () => {
    getReport.mockResolvedValue(report);
    renderPage();

    expect(await screen.findByRole('table', { name: 'By day' })).toBeInTheDocument();
    const sources = screen.getByRole('table', { name: 'By source' });
    expect(within(sources).getByText('Live Intelligence')).toBeInTheDocument();
    // A source this build does not know is still shown, as it is stored.
    expect(within(sources).getByText('SOMETHING_NEW')).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'By provider' })).getByText('GEMINI'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'By model' })).getByText(
        'GEMINI · gemini-2.5-flash-lite',
      ),
    ).toBeInTheDocument();
  });

  it('says when nothing was recorded, and draws no empty tables', async () => {
    getReport.mockResolvedValue({
      ...report,
      totals: totals({ calls: 0 }),
      byDay: [],
      byProvider: [],
      byModel: [],
      bySource: [],
    });
    renderPage();

    expect(
      await screen.findByText('No platform speech-to-text costs in this period.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers a retry when the report cannot be loaded', async () => {
    getReport.mockRejectedValueOnce(new Error('503')).mockResolvedValue(report);
    renderPage();

    const alert = await screen.findByRole('alert');
    await userEvent.click(within(alert).getByRole('button'));

    await waitFor(() => expect(screen.getByTestId('admin-speech-cost-totals')).toBeInTheDocument());
    expect(getReport).toHaveBeenCalledTimes(2);
  });
});
