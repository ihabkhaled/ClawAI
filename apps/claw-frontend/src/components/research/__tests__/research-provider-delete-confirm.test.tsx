import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchProviderDeleteConfirm } from '@/components/research/research-provider-delete-confirm';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import type { SanitizedResearchProvider } from '@/types/research.types';

import { renderWithClient } from './research-template-test-support';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${Object.values(params).join(',')}`,
  }),
}));
vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: { usage: vi.fn() },
}));

const repo = vi.mocked(researchTemplateRepository);
const provider = { id: 'p1', name: 'Serpent Bing' } as unknown as SanitizedResearchProvider;

describe('ResearchProviderDeleteConfirm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('names the rows that share the key and the last askable provider, then confirms', async () => {
    repo.usage.mockResolvedValue({
      providerId: 'p1',
      name: 'Serpent Bing',
      runs: 2,
      sameVendorRows: ['Serpent Google', 'Serpent Brave'],
      onlyAskableProvider: true,
      deepResearchOnly: false,
    });
    const onConfirm = vi.fn();
    renderWithClient(
      <ResearchProviderDeleteConfirm
        provider={provider}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        isPending={false}
      />,
    );

    expect(await screen.findByText(/archiveShared\|Serpent Google, Serpent Brave/)).toBeTruthy();
    expect(screen.getByText(/archiveOnly/)).toBeTruthy();
    fireEvent.click(screen.getByText('researchProviderEdit.delete'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancels without confirming', () => {
    repo.usage.mockResolvedValue({
      providerId: 'p1',
      name: 'x',
      runs: 0,
      sameVendorRows: [],
      onlyAskableProvider: false,
      deepResearchOnly: false,
    });
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    renderWithClient(
      <ResearchProviderDeleteConfirm
        provider={provider}
        onConfirm={onConfirm}
        onCancel={onCancel}
        isPending={false}
      />,
    );
    fireEvent.click(screen.getByText('common.cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
