import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchCatalogImportPanel } from '@/components/research/catalog/research-catalog-import-panel';
import { ResearchCatalogProbeRunPanel } from '@/components/research/catalog/research-catalog-probe-run-panel';
import { ResearchReadingBlockPanel } from '@/components/research/catalog/research-reading-block-panel';
import { Locale } from '@/enums/locale.enum';
import { researchCatalogToolsTranslations } from '@/lib/i18n/locales/research-catalog-tools';
import { ApiClientError } from '@/services/shared/api-client';

const mocks = vi.hoisted(() => ({
  importProbes: vi.fn(),
  listRuns: vi.fn(),
  startRun: vi.fn(),
  cancelRun: vi.fn(),
  listBlocks: vi.fn(),
  addBlock: vi.fn(),
  removeBlock: vi.fn(),
}));

vi.mock('@/repositories/research/research-catalog-tools.repository', () => ({
  researchCatalogToolsRepository: mocks,
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: Locale.EN }),
}));

const EN = researchCatalogToolsTranslations[Locale.EN];

function renderWithClient(node: React.ReactElement): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const typeInto = (testId: string, value: string): void => {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
};

describe('ResearchCatalogImportPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists every problem with its line and sends nothing while one is left', async () => {
    renderWithClient(<ResearchCatalogImportPanel />);
    typeInto(
      'research-catalog-import-text',
      '{"domain":"a.example.com","verdict":"DEAD"}\nnot json\n{"domain":"b.example.com","verdict":"NOPE"}',
    );
    fireEvent.click(screen.getByTestId('research-catalog-import-preview'));
    const errors = await screen.findByTestId('research-catalog-import-errors');
    expect(errors.textContent).toContain('Line 2');
    expect(errors.textContent).toContain('Line 3');
    expect(mocks.importProbes).not.toHaveBeenCalled();
    expect((screen.getByTestId('research-catalog-import-run') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('previews on the server without writing, then imports after the clean preview', async () => {
    mocks.importProbes
      .mockResolvedValueOnce({
        received: 1,
        updated: 1,
        unknownDomains: [],
        rejected: 0,
        dryRun: true,
      })
      .mockResolvedValueOnce({ received: 1, updated: 1, unknownDomains: [], rejected: 0 });
    renderWithClient(<ResearchCatalogImportPanel />);
    typeInto('research-catalog-import-text', '{"domain":"a.example.com","verdict":"READ_FEED"}');
    fireEvent.click(screen.getByTestId('research-catalog-import-preview'));
    await screen.findByTestId('research-catalog-import-summary');
    expect(mocks.importProbes.mock.calls[0]?.[1]).toBe(true);
    fireEvent.click(screen.getByTestId('research-catalog-import-run'));
    await waitFor(() => expect(mocks.importProbes).toHaveBeenCalledTimes(2));
    expect(mocks.importProbes.mock.calls[1]?.[1]).toBe(false);
  });

  it('says the safety scan refused it (422) and that nothing was stored', async () => {
    mocks.importProbes.mockRejectedValue(new ApiClientError({ message: 'refused', status: 422 }));
    renderWithClient(<ResearchCatalogImportPanel />);
    typeInto('research-catalog-import-text', '{"domain":"a.example.com","verdict":"READ_FEED"}');
    fireEvent.click(screen.getByTestId('research-catalog-import-preview'));
    expect((await screen.findByTestId('research-catalog-import-failure')).textContent).toBe(
      EN.importer.failures.REFUSED,
    );
  });

  it('says so when the scanner is down (503) rather than importing', async () => {
    mocks.importProbes.mockRejectedValue(new ApiClientError({ message: 'down', status: 503 }));
    renderWithClient(<ResearchCatalogImportPanel />);
    typeInto('research-catalog-import-text', '{"domain":"a.example.com","verdict":"READ_FEED"}');
    fireEvent.click(screen.getByTestId('research-catalog-import-preview'));
    expect((await screen.findByTestId('research-catalog-import-failure')).textContent).toBe(
      EN.importer.failures.SCANNER_DOWN,
    );
  });
});

describe('ResearchCatalogProbeRunPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const run = (over: Record<string, unknown>): Record<string, unknown> => ({
    id: 'r1',
    kind: 'MANUAL',
    status: 'RUNNING',
    scopeCountry: null,
    scopeType: null,
    total: 40,
    done: 10,
    readable: 7,
    failed: 3,
    cancelRequested: false,
    lastError: null,
    startedAt: null,
    finishedAt: null,
    createdAt: '2026-12-18T00:00:00Z',
    ...over,
  });

  it('shows progress of a running probe and offers cancel, not start', async () => {
    mocks.listRuns.mockResolvedValue([run({})]);
    renderWithClient(<ResearchCatalogProbeRunPanel />);
    const progress = await screen.findByTestId('research-catalog-probe-run-progress');
    expect(progress.textContent).toContain('10 of 40 sites visited: 7 readable, 3 not readable.');
    expect(
      (screen.getByTestId('research-catalog-probe-run-start') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByTestId('research-catalog-probe-run-cancel')).toBeTruthy();
  });

  it('starts a probe for the typed country', async () => {
    mocks.listRuns.mockResolvedValue([]);
    mocks.startRun.mockResolvedValue(run({ status: 'QUEUED', done: 0 }));
    renderWithClient(<ResearchCatalogProbeRunPanel />);
    await screen.findByText(EN.probeRun.noRuns);
    typeInto('research-catalog-probe-run-country', 'eg');
    fireEvent.click(screen.getByTestId('research-catalog-probe-run-start'));
    await waitFor(() => expect(mocks.startRun).toHaveBeenCalledWith({ country: 'EG' }));
  });
});

describe('ResearchReadingBlockPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('adds a block only with a domain and a reason, and says when it already exists', async () => {
    mocks.listBlocks.mockResolvedValue([]);
    mocks.addBlock.mockRejectedValue(new ApiClientError({ message: 'conflict', status: 409 }));
    renderWithClient(<ResearchReadingBlockPanel />);
    const add = screen.getByTestId('research-reading-block-add') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    typeInto('research-reading-block-domain', 'example.com');
    expect(add.disabled).toBe(true);
    typeInto('research-reading-block-reason', 'removal request');
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    expect(await screen.findByText(EN.block.exists)).toBeTruthy();
    expect(mocks.addBlock).toHaveBeenCalledWith({
      domain: 'example.com',
      reason: 'removal request',
    });
  });

  it('lists blocked domains and removes one', async () => {
    mocks.listBlocks.mockResolvedValue([
      {
        id: 'b1',
        domain: 'example.com',
        reason: 'removal request',
        reference: 'T-9',
        createdBy: 'u',
        createdAt: '2026-12-18T00:00:00Z',
      },
    ]);
    mocks.removeBlock.mockResolvedValue(undefined);
    renderWithClient(<ResearchReadingBlockPanel />);
    expect(await screen.findByTestId('research-reading-block-example.com')).toBeTruthy();
    fireEvent.click(screen.getByText(EN.block.remove));
    await waitFor(() => expect(mocks.removeBlock).toHaveBeenCalledWith('b1'));
  });
});

describe('catalogue tools text in 13 languages', () => {
  const flatten = (value: unknown, prefix = ''): Record<string, string> =>
    typeof value === 'string'
      ? { [prefix]: value }
      : Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
          (all, [key, inner]) => ({
            ...all,
            ...flatten(inner, prefix === '' ? key : `${prefix}.${key}`),
          }),
          {},
        );
  const placeholders = (text: string): string[] =>
    [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();

  it.each(Object.values(Locale))(
    '%s has every key and the same placeholders as English',
    (locale) => {
      const english = flatten(researchCatalogToolsTranslations[Locale.EN]);
      const other = flatten(researchCatalogToolsTranslations[locale]);
      expect(Object.keys(other).sort()).toEqual(Object.keys(english).sort());
      for (const [key, text] of Object.entries(other)) {
        expect(text.trim().length, key).toBeGreaterThan(0);
        expect(placeholders(text), `${locale} ${key}`).toEqual(placeholders(english[key] ?? ''));
      }
    },
  );
});
