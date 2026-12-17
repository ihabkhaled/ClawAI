import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchVendorKeyDialog } from '@/components/research/research-vendor-key-dialog';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import { ApiClientError } from '@/services/shared/api-client';

import { renderWithClient } from './research-template-test-support';
import { FAKE_KEY, TEMPLATES } from './research-template.fixtures';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${Object.values(params).join(',')}`,
  }),
}));
vi.mock('@/components/ui/select', async () =>
  (await import('./research-template-test-support')).nativeSelectMock(),
);
vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: { setVendorKey: vi.fn() },
}));

const repo = vi.mocked(researchTemplateRepository);

function open(): ReturnType<typeof vi.fn> {
  const onOpenChange = vi.fn();
  renderWithClient(
    <ResearchVendorKeyDialog open onOpenChange={onOpenChange} templates={TEMPLATES} />,
  );
  return onOpenChange;
}

function fill(): void {
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'serpent' } });
  fireEvent.change(screen.getByLabelText('researchProviderTemplates.vendorApiKey'), {
    target: { value: FAKE_KEY },
  });
}

describe('ResearchVendorKeyDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cannot be sent until a vendor and a key are given', () => {
    open();
    const save = screen.getByText('researchProviderTemplates.save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fill();
    expect(save.disabled).toBe(false);
  });

  it('sends the key once, reports the count, and clears the key', async () => {
    repo.setVendorKey.mockResolvedValue({ vendor: 'serpent', updated: 3, enabled: 0 });
    open();
    fill();
    fireEvent.click(screen.getByLabelText('researchProviderTemplates.enableDefaults'));
    fireEvent.click(screen.getByText('researchProviderTemplates.save'));

    expect((await screen.findByRole('status')).textContent).toContain('vendorSaved|3');
    expect(repo.setVendorKey).toHaveBeenCalledWith({
      vendor: 'serpent',
      apiKey: FAKE_KEY,
      enableDefaults: true,
    });
    expect(
      (screen.getByLabelText('researchProviderTemplates.vendorApiKey') as HTMLInputElement).value,
    ).toBe('');
    expect(screen.queryByText('researchProviderTemplates.save')).toBeNull();
  });

  it('shows a fixed sentence when the server refuses, and never the key', async () => {
    repo.setVendorKey.mockRejectedValue(new ApiClientError({ message: FAKE_KEY, status: 500 }));
    open();
    fill();
    fireEvent.click(screen.getByText('researchProviderTemplates.save'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain(FAKE_KEY);
  });

  it('closes on Close and forgets the typed key', async () => {
    const onOpenChange = open();
    fill();
    fireEvent.click(screen.getByText('researchProviderTemplates.close'));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(
      (screen.getByLabelText('researchProviderTemplates.vendorApiKey') as HTMLInputElement).value,
    ).toBe('');
  });
});
