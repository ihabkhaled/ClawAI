import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchCatalogSection } from '@/components/research/catalog/research-catalog-section';
import { Locale } from '@/enums/locale.enum';
import { ResearchCatalogOwnershipLabel } from '@/enums/research-catalog-ownership-label.enum';
import { ResearchCatalogSourceType } from '@/enums/research-catalog-source-type.enum';
import { ResearchCatalogVerdict } from '@/enums/research-catalog-verdict.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { ResearchCatalogSource } from '@/types/research-catalog.types';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  probe: vi.fn(),
}));

vi.mock('@/repositories/research/research-catalog.repository', () => ({
  researchCatalogRepository: mocks,
}));
vi.mock('@/repositories/research/research-catalog-tools.repository', () => ({
  researchCatalogToolsRepository: {
    listRuns: vi.fn().mockResolvedValue([]),
    listBlocks: vi.fn().mockResolvedValue([]),
    startRun: vi.fn(),
    cancelRun: vi.fn(),
    addBlock: vi.fn(),
    removeBlock: vi.fn(),
    importProbes: vi.fn(),
  },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(Locale.EN, key, params),
    locale: Locale.EN,
  }),
}));

const source = (overrides: Partial<ResearchCatalogSource>): ResearchCatalogSource => ({
  id: 'id-1',
  domain: 'example.org',
  name: 'example.org',
  homeUrl: 'https://example.org/',
  sourceType: ResearchCatalogSourceType.NEWS,
  countries: ['EG'],
  languages: ['ar'],
  ownershipLabel: ResearchCatalogOwnershipLabel.UNKNOWN,
  ownershipSource: null,
  feedUrl: null,
  readRoute: null,
  lastVerdict: null,
  lastProbedAt: null,
  successCount: 0,
  failureCount: 0,
  enabled: true,
  isSystem: true,
  ...overrides,
});

const renderSection = (): void => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ResearchCatalogSection />
    </QueryClientProvider>,
  );
};

describe('ResearchCatalogSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue({
      data: [source({})],
      meta: { total: 1, page: 1, limit: 25, totalPages: 1 },
    });
  });

  it('fetches nothing until it is opened', () => {
    renderSection();
    expect(mocks.list).not.toHaveBeenCalled();
    expect(screen.getByTestId('research-catalog-toggle')).toBeTruthy();
  });

  it('lists the page once opened and sends the filter and page size to the API', async () => {
    renderSection();
    fireEvent.click(screen.getByTestId('research-catalog-toggle'));
    expect(await screen.findByTestId('research-catalog-row-example.org')).toBeTruthy();
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 25, q: '', country: '' }),
    );
    fireEvent.change(screen.getByTestId('research-catalog-country'), { target: { value: 'eg' } });
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ country: 'EG', page: 1 }),
      ),
    );
  });

  it('probes a site through the API and shows the verdict', async () => {
    mocks.probe.mockResolvedValue({
      domain: 'example.org',
      verdict: ResearchCatalogVerdict.READ_FEED,
      route: 'FEED',
      protocol: 'RSS',
      feedUrl: null,
      itemCount: 3,
      latencyMs: 10,
    });
    renderSection();
    fireEvent.click(screen.getByTestId('research-catalog-toggle'));
    fireEvent.click(await screen.findByTestId('research-catalog-probe-example.org'));
    await waitFor(() => expect(mocks.probe).toHaveBeenCalledWith('id-1'));
    expect((await screen.findByTestId('research-catalog-notice')).textContent).toContain(
      'example.org',
    );
  });

  it('refuses a label without its source before calling the API', async () => {
    renderSection();
    fireEvent.click(screen.getByTestId('research-catalog-toggle'));
    fireEvent.click(await screen.findByTestId('research-catalog-add'));
    fireEvent.change(screen.getByTestId('research-catalog-form-domain'), {
      target: { value: 'new-site.org' },
    });
    fireEvent.click(screen.getByTestId('research-catalog-form-label'));
    fireEvent.click(await screen.findByRole('option', { name: 'Mainstream' }));
    fireEvent.click(screen.getByTestId('research-catalog-form-submit'));
    expect((await screen.findByTestId('research-catalog-form-error')).textContent).not.toBe('');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('creates a site with the typed values', async () => {
    mocks.create.mockResolvedValue(source({ id: 'id-2', domain: 'new-site.org' }));
    renderSection();
    fireEvent.click(screen.getByTestId('research-catalog-toggle'));
    fireEvent.click(await screen.findByTestId('research-catalog-add'));
    fireEvent.change(screen.getByTestId('research-catalog-form-domain'), {
      target: { value: 'New-Site.org' },
    });
    fireEvent.click(screen.getByTestId('research-catalog-form-submit'));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ domain: 'new-site.org', ownershipSource: null }),
      ),
    );
  });
});
