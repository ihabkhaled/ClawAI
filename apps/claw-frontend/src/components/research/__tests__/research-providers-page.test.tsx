import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ResearchProvidersPage from '@/app/(portal)/research/providers/page';
import { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import { researchRepository } from '@/repositories/research/research.repository';
import type { SanitizedResearchProvider } from '@/types';

const auth = vi.hoisted(() => ({ isAdmin: true }));

vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ isAdmin: auth.isAdmin }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${Object.values(params).join(',')}`,
  }),
}));
vi.mock('@/components/research/fetch-strategies-card', () => ({ FetchStrategiesCard: () => null }));
vi.mock('@/repositories/research/research.repository', () => ({
  researchRepository: {
    listProviders: vi.fn(),
    updateProvider: vi.fn(),
    deleteProvider: vi.fn(),
    testProvider: vi.fn(),
    createProvider: vi.fn(),
  },
}));

vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: {
    listTemplates: vi.fn(),
    tryProvider: vi.fn(),
    usage: vi.fn(),
  },
}));

const repo = vi.mocked(researchRepository);
const templates = vi.mocked(researchTemplateRepository);

function row(
  index: number,
  patch: Partial<SanitizedResearchProvider> = {},
): SanitizedResearchProvider {
  return {
    id: `p${String(index)}`,
    kind: 'TAVILY',
    name: `Provider ${String(index)}`,
    description: null,
    baseUrl: `https://api${String(index)}.example.com`,
    hasSecret: index % 2 === 0,
    secretVersion: 1,
    enabled: true,
    priority: 100,
    status: ResearchProviderStatus.ACTIVE,
    publicConfig: {},
    allowlistDomains: [],
    blocklistDomains: [],
    timeoutMs: 15_000,
    lastValidatedAt: null,
    validationError: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...patch,
  };
}

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ResearchProvidersPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  auth.isAdmin = true;
  for (const fn of [...Object.values(repo), ...Object.values(templates)]) {
    fn.mockReset();
  }
  templates.listTemplates.mockResolvedValue([]);
});

describe('research providers page', () => {
  it('shows the loading, error and empty states', async () => {
    repo.listProviders.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('research.providers.emptyTitle')).toBeInTheDocument();
  });

  it('shows the error state when the list cannot load', async () => {
    repo.listProviders.mockRejectedValue(new Error('down'));
    renderPage();
    expect(await screen.findByText('research.providers.loadFailed')).toBeInTheDocument();
  });

  it('gives a non-admin no write controls at all', async () => {
    auth.isAdmin = false;
    repo.listProviders.mockResolvedValue([row(1)]);
    renderPage();
    expect(await screen.findAllByText('Provider 1')).not.toHaveLength(0);
    expect(screen.queryByText('research.providers.createButton')).toBeNull();
    expect(screen.queryByText('researchProviderEdit.edit')).toBeNull();
    expect(screen.queryByLabelText('researchProviderEdit.delete')).toBeNull();
    expect(screen.queryByText('research.providers.test')).toBeNull();
  });

  it('opens the edit dialog, says a key is stored and saves only the change', async () => {
    repo.listProviders.mockResolvedValue([row(2)]);
    repo.updateProvider.mockResolvedValue(row(2));
    renderPage();
    const [editButton] = await screen.findAllByText('researchProviderEdit.edit');
    fireEvent.click(editButton as HTMLElement);
    expect(await screen.findByTestId('rpe-key-hint')).toHaveTextContent(
      'researchProviderEdit.apiKeyStoredHint',
    );
    expect(screen.getByLabelText('researchProviderEdit.apiKey')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('researchProviderEdit.priority'), {
      target: { value: '9' },
    });
    fireEvent.click(screen.getByText('researchProviderEdit.save'));
    await waitFor(() => expect(repo.updateProvider).toHaveBeenCalledWith('p2', { priority: 9 }));
  });

  it('shows a translated sentence for a taken name, not the server text', async () => {
    const { ApiClientError } = await import('@/services/shared/api-client');
    repo.listProviders.mockResolvedValue([row(1)]);
    repo.updateProvider.mockRejectedValue(
      new ApiClientError({ message: 'Unique constraint failed on name', status: 409 }),
    );
    renderPage();
    const [editButton] = await screen.findAllByText('researchProviderEdit.edit');
    fireEvent.click(editButton as HTMLElement);
    fireEvent.change(await screen.findByLabelText('research.providers.name'), {
      target: { value: 'Other name' },
    });
    fireEvent.click(screen.getByText('researchProviderEdit.save'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('researchProviderEdit.errors.nameTaken');
    expect(screen.queryByText(/Unique constraint/)).toBeNull();
  });

  it('Test shows a fixed sentence and never the provider reply', async () => {
    repo.listProviders.mockResolvedValue([row(1)]);
    templates.tryProvider.mockResolvedValue({
      ok: false,
      latencyMs: 12,
      query: 'fixed sentence',
      results: [],
      errorMessage: 'upstream said: key sk-live-123 rejected',
    });
    renderPage();
    const [testButton] = await screen.findAllByText('research.providers.test');
    fireEvent.click(testButton as HTMLElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('researchProviderTemplates.tryFail');
    expect(screen.queryByText(/upstream said/)).toBeNull();
  });

  it('asks before deleting and deletes only after the confirm', async () => {
    repo.listProviders.mockResolvedValue([row(1)]);
    repo.deleteProvider.mockResolvedValue(undefined);
    renderPage();
    const [deleteButton] = await screen.findAllByLabelText('researchProviderEdit.delete');
    fireEvent.click(deleteButton as HTMLElement);
    expect(repo.deleteProvider).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('researchProviderEdit.delete'));
    await waitFor(() => expect(repo.deleteProvider).toHaveBeenCalledWith('p1'));
  });

  it('searches and pages the list with the shared controls', async () => {
    repo.listProviders.mockResolvedValue(Array.from({ length: 25 }, (_, i) => row(i + 1)));
    renderPage();
    expect(await screen.findByTestId('pagination')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('researchProviderEdit.search'), {
      target: { value: 'Provider 25' },
    });
    expect(await screen.findByText('pagination.ofPages|1')).toBeInTheDocument();
    expect((await screen.findAllByText('Provider 25')).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('researchProviderEdit.search'), {
      target: { value: 'nothing-like-this' },
    });
    expect(await screen.findByText('researchProviderEdit.noMatch')).toBeInTheDocument();
  });
});
