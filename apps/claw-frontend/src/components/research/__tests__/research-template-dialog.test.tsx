import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchTemplateDialog } from '@/components/research/research-template-dialog';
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
  researchTemplateRepository: { createFromTemplate: vi.fn(), tryProvider: vi.fn() },
}));

const repo = vi.mocked(researchTemplateRepository);

function open(onOpenChange = vi.fn()): ReturnType<typeof vi.fn> {
  renderWithClient(
    <ResearchTemplateDialog open onOpenChange={onOpenChange} templates={TEMPLATES} />,
  );
  return onOpenChange;
}

function pick(id: string): void {
  const [select] = screen.getAllByRole('combobox');
  if (select === undefined) {
    throw new Error('the template select is missing');
  }
  fireEvent.change(select, { target: { value: id } });
}

describe('ResearchTemplateDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fills the form, saves, then shows the fixed try sentence and the first results', async () => {
    repo.createFromTemplate.mockResolvedValue({ id: 'new1' } as never);
    repo.tryProvider.mockResolvedValue({
      ok: true,
      latencyMs: 12,
      query: 'fixed sentence',
      results: [{ title: 'First hit', url: 'https://hit.example', snippet: 'About it' }],
    });
    open();

    pick('t1');
    expect(screen.getByText('Plain web results')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.name'), {
      target: { value: 'My provider' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.apiKey'), {
      target: { value: FAKE_KEY },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.baseUrl'), {
      target: { value: 'https://vendor.example/v2' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.priority'), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.timeoutMs'), {
      target: { value: '9000' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.costPerCall'), {
      target: { value: '70' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.allowlist'), {
      target: { value: 'a.example' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.blocklist'), {
      target: { value: 'b.example' },
    });
    fireEvent.click(screen.getByText('researchProviderTemplates.save'));

    expect(await screen.findByText('First hit')).toBeTruthy();
    expect(repo.createFromTemplate).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(repo.createFromTemplate.mock.calls[0]?.[0]);
    expect(sent).toContain('My provider');
    expect(sent).toContain(FAKE_KEY);
    expect(repo.tryProvider).toHaveBeenCalledWith('new1');
    expect(
      (screen.getByLabelText('researchProviderTemplates.apiKey') as HTMLInputElement).value,
    ).toBe('');
    expect(screen.queryByText('researchProviderTemplates.save')).toBeNull();
  });

  it('offers an engine choice and hides the key box for a template that needs none', () => {
    open();
    pick('t1');
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    pick('t2');
    expect(screen.getByText('researchProviderTemplates.noKeyNeeded')).toBeTruthy();
    expect(screen.queryByLabelText('researchProviderTemplates.apiKey')).toBeNull();
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.mapping'), {
      target: { value: '{ not json' },
    });
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.name'), {
      target: { value: 'Free' },
    });
    fireEvent.click(screen.getByText('researchProviderTemplates.save'));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(repo.createFromTemplate).not.toHaveBeenCalled();
  });

  it('shows a fixed sentence, not the server text, when saving fails', async () => {
    repo.createFromTemplate.mockRejectedValue(
      new ApiClientError({ message: 'raw server text', status: 409 }),
    );
    open();
    pick('t1');
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.name'), {
      target: { value: 'Taken' },
    });
    fireEvent.click(screen.getByText('researchProviderTemplates.save'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('researchProviderTemplates.errors');
    expect(alert.textContent).not.toContain('raw server text');
    expect(repo.tryProvider).not.toHaveBeenCalled();
  });

  it('closes on Close and forgets what was typed', async () => {
    const onOpenChange = open();
    pick('t1');
    fireEvent.change(screen.getByLabelText('researchProviderTemplates.name'), {
      target: { value: 'Draft' },
    });
    fireEvent.click(screen.getByText('researchProviderTemplates.close'));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(repo.createFromTemplate).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText('researchProviderTemplates.name') as HTMLInputElement).value,
    ).toBe('');
  });
});
