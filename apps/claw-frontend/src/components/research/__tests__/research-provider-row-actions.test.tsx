import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchProviderRowActions } from '@/components/research/research-provider-row-actions';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import type { ResearchProviderAdminRow } from '@/types/research-provider-template.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${Object.values(params).join(',')}`,
  }),
}));
vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: {
    usage: vi.fn(),
    duplicate: vi.fn(),
    clearCredit: vi.fn(),
    tryProvider: vi.fn(),
  },
}));

const repo = vi.mocked(researchTemplateRepository);

const provider = {
  id: 'p1',
  name: 'Serpent Bing',
  needsKey: true,
  creditExhaustedAt: '2026-12-17T00:00:00.000Z',
} as unknown as ResearchProviderAdminRow;

function renderActions(canWrite = true): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ResearchProviderRowActions provider={provider} canWrite={canWrite} />
    </QueryClientProvider>,
  );
}

describe('ResearchProviderRowActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('gives a reader no buttons (the badges live in the table columns)', () => {
    renderActions(false);
    expect(screen.queryByText('researchProviderTemplates.duplicate')).toBeNull();
    expect(screen.queryByText('research.providers.test')).toBeNull();
    expect(screen.queryByText('researchProviderTemplates.clearCredit')).toBeNull();
  });

  it('clears out-of-credit and shows the fixed sentence plus the first results of a try', async () => {
    repo.clearCredit.mockResolvedValue(undefined);
    repo.tryProvider.mockResolvedValue({
      ok: true,
      latencyMs: 9,
      query: 'fixed sentence',
      results: [{ title: 'One', url: 'https://one.example', snippet: 'About one' }],
    });
    renderActions();

    fireEvent.click(screen.getByText('researchProviderTemplates.clearCredit'));
    await waitFor(() => expect(repo.clearCredit).toHaveBeenCalledWith('p1'));
    fireEvent.click(screen.getByText('research.providers.test'));

    expect(await screen.findByText('One')).toBeTruthy();
    expect(screen.getByText('https://one.example')).toBeTruthy();
  });

  it('tries with the safe default first, then with the sample the admin typed in the panel', async () => {
    repo.tryProvider.mockResolvedValue({
      ok: true,
      latencyMs: 9,
      query: 'nasa',
      results: [{ title: 'One', url: 'https://one.example', snippet: null }],
    });
    renderActions();

    fireEvent.click(screen.getByText('research.providers.test'));
    await screen.findByText('One');
    expect(repo.tryProvider).toHaveBeenLastCalledWith('p1');

    const box = screen.getByLabelText(
      'researchProviderTemplates.trySampleLabel',
    ) as HTMLInputElement;
    expect(box.placeholder).toBe('nasa');
    fireEvent.change(box, { target: { value: '  @spacex ' } });
    fireEvent.click(screen.getByText('researchProviderTemplates.tryButton'));
    await waitFor(() => expect(repo.tryProvider).toHaveBeenLastCalledWith('p1', '@spacex'));
  });

  it('duplicates under a new name and closes the dialog', async () => {
    repo.duplicate.mockResolvedValue({ id: 'p2' } as never);
    renderActions();

    fireEvent.click(screen.getByText('researchProviderTemplates.duplicate'));
    const name = screen.getByLabelText(
      'researchProviderTemplates.duplicateName',
    ) as HTMLInputElement;
    expect(name.value).toBe('Serpent Bing 2');
    fireEvent.change(name, { target: { value: 'Serpent Copy' } });
    fireEvent.click(
      screen.getAllByText('researchProviderTemplates.duplicate').at(-1) as HTMLElement,
    );

    await waitFor(() =>
      expect(repo.duplicate).toHaveBeenCalledWith('p1', { name: 'Serpent Copy' }),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText('researchProviderTemplates.duplicateName')).toBeNull(),
    );
  });

  it('cancels a duplicate without sending anything', () => {
    renderActions();
    fireEvent.click(screen.getByText('researchProviderTemplates.duplicate'));
    fireEvent.click(screen.getByText('researchProviderTemplates.close'));
    expect(repo.duplicate).not.toHaveBeenCalled();
  });

  it('shows a fixed sentence when a try fails to reach the server', async () => {
    repo.tryProvider.mockRejectedValue(new Error('raw network text'));
    renderActions();
    fireEvent.click(screen.getByText('research.providers.test'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain('raw network text');
  });
});
