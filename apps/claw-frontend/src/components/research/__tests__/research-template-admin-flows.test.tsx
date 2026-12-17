import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchTemplatesDialog } from '@/components/research/research-templates-dialog';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { ResearchProviderTemplateDetail } from '@/types/research-provider-template.types';

import { LANGUAGES, lang, translate } from './research-admin-i18n-support';
import { renderWithClient } from './research-template-test-support';
import { TEMPLATES } from './research-template.fixtures';

vi.mock('@/lib/i18n', async () => (await import('./research-admin-i18n-support')).realI18nMock());
vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: { getTemplate: vi.fn(), updateTemplate: vi.fn() },
}));

const repo = vi.mocked(researchTemplateRepository);

const CONFIG = { publicConfig: { mapping: { request: { fixed: { engine: 'google' } } } } };
const DETAIL: ResearchProviderTemplateDetail = {
  ...(TEMPLATES[0] as NonNullable<(typeof TEMPLATES)[0]>),
  config: CONFIG,
  deepResearchOnly: false,
};

describe.each(LANGUAGES)('templates screen (%s)', (_name, locale) => {
  beforeEach(() => {
    vi.clearAllMocks();
    lang.locale = locale;
    repo.getTemplate.mockResolvedValue(DETAIL);
    repo.updateTemplate.mockResolvedValue(TEMPLATES[0] as never);
  });

  const open = (): void => {
    renderWithClient(<ResearchTemplatesDialog open onOpenChange={vi.fn()} templates={TEMPLATES} />);
  };
  const edit = async (): Promise<HTMLElement> => {
    open();
    fireEvent.click(screen.getAllByText(translate('researchProviderEdit.edit'))[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(
        within(dialog).getByLabelText(translate('researchProviderTemplates.name')),
      ).toHaveValue('Web search'),
    );
    return dialog;
  };

  it('lists every template with its state and switches one off in one click', async () => {
    open();
    expect(screen.getByText('Web search')).toBeInTheDocument();
    expect(screen.getAllByText(translate('researchProviderTemplates.templateSystem'))).toHaveLength(
      2,
    );

    fireEvent.click(
      screen.getByRole('switch', {
        name: translate('researchProviderTemplates.switchOff', { name: 'Web search' }),
      }),
    );

    await waitFor(() => expect(repo.updateTemplate).toHaveBeenCalledWith('t1', { enabled: false }));
  });

  it('shows a template that is off as off, and switches it on', async () => {
    renderWithClient(
      <ResearchTemplatesDialog
        open
        onOpenChange={vi.fn()}
        templates={[{ ...(TEMPLATES[0] as NonNullable<(typeof TEMPLATES)[0]>), enabled: false }]}
      />,
    );
    expect(screen.getByText(translate('researchProviderTemplates.stateOff'))).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('switch', {
        name: translate('researchProviderTemplates.switchOn', { name: 'Web search' }),
      }),
    );
    await waitFor(() => expect(repo.updateTemplate).toHaveBeenCalledWith('t1', { enabled: true }));
  });

  it('edits a template and sends only what changed', async () => {
    const dialog = await edit();
    expect(
      within(dialog).getByLabelText(translate('researchProviderTemplates.templateConfig')),
    ).toHaveAttribute('dir', 'ltr');

    fireEvent.change(within(dialog).getByLabelText(translate('researchProviderTemplates.name')), {
      target: { value: 'Our web search' },
    });
    fireEvent.change(
      within(dialog).getByLabelText(translate('researchProviderTemplates.costPerCall')),
      {
        target: { value: '' },
      },
    );
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));

    await waitFor(() =>
      expect(repo.updateTemplate).toHaveBeenCalledWith('t1', {
        label: 'Our web search',
        costMicroUsdPerCall: null,
      }),
    );
  });

  it('refuses a config that is not JSON, and values out of range, before anything is sent', async () => {
    const dialog = await edit();
    fireEvent.change(
      within(dialog).getByLabelText(translate('researchProviderTemplates.templateConfig')),
      { target: { value: '{ nope' } },
    );
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.mappingJson'),
    );

    fireEvent.change(
      within(dialog).getByLabelText(translate('researchProviderTemplates.templateConfig')),
      { target: { value: JSON.stringify(CONFIG) } },
    );
    fireEvent.change(
      within(dialog).getByLabelText(translate('researchProviderTemplates.timeoutMs')),
      {
        target: { value: '5' },
      },
    );
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.templateFields'),
    );
    expect(repo.updateTemplate).not.toHaveBeenCalled();
  });

  it('says nothing changed instead of sending an empty edit', async () => {
    const dialog = await edit();
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.nothingChanged'),
    );
    expect(repo.updateTemplate).not.toHaveBeenCalled();
  });

  it('shows one clear sentence when the server refuses the config, never its text', async () => {
    repo.updateTemplate.mockRejectedValue(
      new ApiClientError({
        message: 'auth.token looks like a secret',
        status: 400,
        code: 'CONFIG_INVALID',
      }),
    );
    const dialog = await edit();
    fireEvent.change(within(dialog).getByLabelText(translate('researchProviderTemplates.name')), {
      target: { value: 'Another' },
    });
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.configInvalid'),
    );
    expect(screen.queryByText(/looks like a secret/)).toBeNull();
  });

  it('says the template is gone on a 404', async () => {
    repo.updateTemplate.mockRejectedValue(new ApiClientError({ message: 'gone', status: 404 }));
    const dialog = await edit();
    fireEvent.change(within(dialog).getByLabelText(translate('researchProviderTemplates.name')), {
      target: { value: 'Another' },
    });
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.templateGone'),
    );
  });
});
