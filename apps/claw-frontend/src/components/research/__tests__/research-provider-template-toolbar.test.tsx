import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchProviderTemplateToolbar } from '@/components/research/research-provider-template-toolbar';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';

import { renderWithClient } from './research-template-test-support';
import { TEMPLATES } from './research-template.fixtures';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/components/ui/select', async () =>
  (await import('./research-template-test-support')).nativeSelectMock(),
);
vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: { listTemplates: vi.fn() },
}));

const repo = vi.mocked(researchTemplateRepository);

describe('ResearchProviderTemplateToolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.listTemplates.mockResolvedValue(TEMPLATES);
  });

  it('opens the add dialog with the fetched templates, then the vendor-key dialog', async () => {
    renderWithClient(<ResearchProviderTemplateToolbar />);
    expect(screen.queryByText('researchProviderTemplates.dialogTitle')).toBeNull();

    fireEvent.click(screen.getByText('researchProviderTemplates.addFromTemplate'));
    expect(await screen.findByText('researchProviderTemplates.dialogTitle')).toBeTruthy();
    expect(await screen.findByText('Web search')).toBeTruthy();
    fireEvent.click(screen.getByText('researchProviderTemplates.close'));

    fireEvent.click(screen.getByText('researchProviderTemplates.vendorKey'));
    expect(await screen.findByText('researchProviderTemplates.vendorTitle')).toBeTruthy();
    expect(await screen.findByText('serpent')).toBeTruthy();
  });
});
