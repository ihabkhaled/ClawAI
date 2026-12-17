import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ResearchProvidersPage from '@/app/(portal)/research/providers/page';
import { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import { researchRepository } from '@/repositories/research/research.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { SanitizedResearchProvider } from '@/types';

import { LANGUAGES, lang, translate } from './research-admin-i18n-support';
import { renderWithClient } from './research-template-test-support';
import { TEMPLATES } from './research-template.fixtures';

const auth = vi.hoisted(() => ({ isAdmin: true }));

vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ isAdmin: auth.isAdmin }),
}));
vi.mock('@/lib/i18n', async () => (await import('./research-admin-i18n-support')).realI18nMock());
vi.mock('@/components/ui/select', async () =>
  (await import('./research-template-test-support')).nativeSelectMock(),
);
vi.mock('@/components/research/fetch-strategies-card', () => ({ FetchStrategiesCard: () => null }));
vi.mock('@/repositories/research/research.repository', () => ({
  researchRepository: {
    listProviders: vi.fn(),
    updateProvider: vi.fn(),
    deleteProvider: vi.fn(),
    createProvider: vi.fn(),
  },
}));
vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: {
    listTemplates: vi.fn(),
    tryProvider: vi.fn(),
    usage: vi.fn(),
    duplicate: vi.fn(),
    setVendorKey: vi.fn(),
    clearCredit: vi.fn(),
  },
}));

const repo = vi.mocked(researchRepository);
const templates = vi.mocked(researchTemplateRepository);

const GOOGLE = { mapping: { request: { fixed: { engine: 'google' } } } };

function row(id: string, patch: Partial<SanitizedResearchProvider>): SanitizedResearchProvider {
  return {
    id,
    kind: 'GENERIC_HTTP',
    name: `Row ${id}`,
    description: null,
    baseUrl: 'https://vendor.example',
    hasSecret: false,
    secretVersion: 0,
    enabled: false,
    priority: 100,
    status: ResearchProviderStatus.DISABLED,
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

const ROWS = [
  row('a', {
    name: 'Serpent Google',
    vendor: 'serpent',
    templateId: 't1',
    hasSecret: true,
    enabled: true,
    status: ResearchProviderStatus.ACTIVE,
    costMicroUsdPerCall: 600,
    publicConfig: GOOGLE,
  }),
  row('b', {
    name: 'Serpent Video',
    vendor: 'serpent',
    templateId: 't1',
    needsKey: true,
    deepResearchOnly: true,
    creditExhaustedAt: '2026-12-17T00:00:00.000Z',
    publicConfig: GOOGLE,
  }),
  row('c', { name: 'Own Tavily', kind: 'TAVILY', hasSecret: true }),
];

beforeEach(() => {
  auth.isAdmin = true;
  for (const fn of [...Object.values(repo), ...Object.values(templates)]) {
    fn.mockReset();
  }
  repo.listProviders.mockResolvedValue(ROWS);
  templates.listTemplates.mockResolvedValue(TEMPLATES);
});

describe.each(LANGUAGES)('provider screen admin flows (%s)', (_name, locale) => {
  beforeEach(() => {
    lang.locale = locale;
  });

  const page = async (): Promise<void> => {
    renderWithClient(<ResearchProvidersPage />);
    await screen.findAllByText('Serpent Google');
  };
  // The shared table also renders a card per row for narrow screens; the tests read the table row.
  const rowOf = (name: string): HTMLElement =>
    screen
      .getAllByText(name)
      .map((node) => node.closest('tr'))
      .find((tr): tr is HTMLTableRowElement => tr !== null) as HTMLElement;

  it('shows key, on or off, out of credit, scope and cost on every row', async () => {
    await page();
    const a = rowOf('Serpent Google');
    expect(within(a).getByText(translate('research.providers.secretStored'))).toBeInTheDocument();
    expect(within(a).getByText(translate('researchProviderTemplates.stateOn'))).toBeInTheDocument();
    // The kind and the vendor are display names, never the upper-case code or the lower-case slug.
    expect(
      within(a).getByText(translate('researchProviderTemplates.kindNames.GENERIC_HTTP')),
    ).toBeInTheDocument();
    expect(within(a).getByText('Serpent')).toBeInTheDocument();
    expect(within(a).queryByText('GENERIC_HTTP')).toBeNull();
    expect(
      within(a).getByText(translate('researchProviderTemplates.scopeChat')),
    ).toBeInTheDocument();
    expect(within(a).getByText('$0.0006')).toHaveAttribute('dir', 'ltr');
    const b = rowOf('Serpent Video');
    expect(
      within(b).getByText(translate('researchProviderTemplates.needsKey')),
    ).toBeInTheDocument();
    expect(
      within(b).getByText(translate('researchProviderTemplates.outOfCredit')),
    ).toBeInTheDocument();
    expect(
      within(b).getByText(translate('researchProviderTemplates.stateOff')),
    ).toBeInTheDocument();
    expect(
      within(b).getByText(translate('researchProviderTemplates.scopeDeep')),
    ).toBeInTheDocument();
  });

  it('switches a row off in one click, and a row with no key cannot be switched on', async () => {
    repo.updateProvider.mockResolvedValue(ROWS[0] as SanitizedResearchProvider);
    await page();

    fireEvent.click(
      within(rowOf('Serpent Google')).getByRole('switch', {
        name: translate('researchProviderTemplates.switchOff', { name: 'Serpent Google' }),
      }),
    );

    await waitFor(() => expect(repo.updateProvider).toHaveBeenCalledWith('a', { enabled: false }));
    expect(
      within(rowOf('Serpent Video')).getByRole('switch', {
        name: translate('researchProviderTemplates.switchOn', { name: 'Serpent Video' }),
      }),
    ).toBeDisabled();
  });

  it('shows a sentence, not the server text, when the switch cannot save', async () => {
    repo.updateProvider.mockRejectedValue(new ApiClientError({ message: 'db down', status: 500 }));
    await page();
    fireEvent.click(within(rowOf('Serpent Google')).getAllByRole('switch')[0] as HTMLElement);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(translate('researchProviderEdit.errors.saveFailed'));
    expect(screen.queryByText(/db down/)).toBeNull();
  });

  it('filters the 35 rows by vendor', async () => {
    await page();
    const label = document.querySelector('label[for="rp-vendor-filter"]');
    expect(label).toHaveTextContent(translate('researchProviderTemplates.vendorFilter'));
    const filter = label?.parentElement?.querySelector('select') as HTMLSelectElement;

    fireEvent.change(filter, { target: { value: 'serpent' } });
    expect(screen.queryByText('Own Tavily')).toBeNull();
    expect(screen.getAllByText('Serpent Video').length).toBeGreaterThan(0);

    fireEvent.change(filter, { target: { value: '__none__' } });
    expect(screen.queryByText('Serpent Google')).toBeNull();
    expect(screen.getAllByText('Own Tavily').length).toBeGreaterThan(0);
  });

  it('shows per vendor whether a key is stored, and sets it from the vendor bar', async () => {
    templates.setVendorKey.mockResolvedValue({ vendor: 'serpent', updated: 2, enabled: 0 });
    await page();
    const state = translate('researchProviderTemplates.vendorKeyState', {
      vendor: 'Serpent',
      stored: 1,
      total: 2,
    });
    expect(screen.getByText(state)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: translate('researchProviderTemplates.vendorSetKey', { vendor: 'Serpent' }),
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(state)).toBeInTheDocument();
    fireEvent.change(
      within(dialog).getByLabelText(translate('researchProviderTemplates.vendorApiKey')),
      {
        target: { value: 'fake-credential-1' },
      },
    );
    fireEvent.click(within(dialog).getByText(translate('researchProviderTemplates.save')));

    await waitFor(() =>
      expect(templates.setVendorKey).toHaveBeenCalledWith({
        vendor: 'serpent',
        apiKey: 'fake-credential-1',
        enableDefaults: false,
      }),
    );
  });

  it('Test shows the fixed sentence and the first results', async () => {
    templates.tryProvider.mockResolvedValue({
      ok: true,
      latencyMs: 8,
      query: 'best open source vector database',
      results: [{ title: 'First hit', url: 'https://hit.example', snippet: 'About it' }],
    });
    await page();
    fireEvent.click(
      within(rowOf('Serpent Google')).getByText(translate('research.providers.test')),
    );
    expect(await screen.findByText('First hit')).toBeInTheDocument();
    expect(screen.getByText('https://hit.example')).toHaveAttribute('dir', 'ltr');
    expect(templates.tryProvider).toHaveBeenCalledWith('a');
  });

  it('edits the engine and the mapping and saves only the public config', async () => {
    repo.updateProvider.mockResolvedValue(ROWS[0] as SanitizedResearchProvider);
    await page();
    fireEvent.click(
      within(rowOf('Serpent Google')).getByText(translate('researchProviderEdit.edit')),
    );
    const dialog = await screen.findByRole('dialog');

    const mapping = within(dialog).getByLabelText(
      translate('researchProviderTemplates.mapping'),
    ) as HTMLTextAreaElement;
    expect(mapping).toHaveAttribute('dir', 'ltr');
    expect(JSON.parse(mapping.value)).toEqual(GOOGLE.mapping);
    const engine = within(dialog).getAllByRole('combobox')[0] as HTMLSelectElement;
    expect(engine.value).toBe('google');
    fireEvent.change(engine, { target: { value: 'bing' } });
    fireEvent.click(within(dialog).getByText(translate('researchProviderEdit.save')));

    await waitFor(() =>
      expect(repo.updateProvider).toHaveBeenCalledWith('a', {
        publicConfig: { mapping: { request: { fixed: { engine: 'bing' } } } },
      }),
    );
  });

  it('sends a changed mapping, and refuses text that is not JSON before anything is sent', async () => {
    repo.updateProvider.mockResolvedValue(ROWS[0] as SanitizedResearchProvider);
    await page();
    fireEvent.click(
      within(rowOf('Serpent Google')).getByText(translate('researchProviderEdit.edit')),
    );
    const dialog = await screen.findByRole('dialog');
    const mapping = within(dialog).getByLabelText(translate('researchProviderTemplates.mapping'));

    fireEvent.change(mapping, { target: { value: '{ not json' } });
    fireEvent.click(within(dialog).getByText(translate('researchProviderEdit.save')));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.mappingJson'),
    );
    expect(repo.updateProvider).not.toHaveBeenCalled();

    fireEvent.change(mapping, { target: { value: '{"request":{"fixed":{"engine":"yahoo"}}}' } });
    fireEvent.click(within(dialog).getByText(translate('researchProviderEdit.save')));
    await waitFor(() =>
      expect(repo.updateProvider).toHaveBeenCalledWith('a', {
        publicConfig: { mapping: { request: { fixed: { engine: 'yahoo' } } } },
      }),
    );
  });

  it('shows one clear sentence when the server refuses the mapping, never its raw text', async () => {
    repo.updateProvider.mockRejectedValue(
      new ApiClientError({
        message: 'auth.token looks like a secret',
        status: 400,
        code: 'CONFIG_INVALID',
      }),
    );
    await page();
    fireEvent.click(
      within(rowOf('Serpent Google')).getByText(translate('researchProviderEdit.edit')),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(
      within(dialog).getByLabelText(translate('researchProviderTemplates.mapping')),
      {
        target: { value: '{"auth":{"x":"y"}}' },
      },
    );
    fireEvent.click(within(dialog).getByText(translate('researchProviderEdit.save')));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      translate('researchProviderTemplates.errors.configInvalid'),
    );
    expect(screen.queryByText(/looks like a secret/)).toBeNull();
  });

  it('Duplicate asks for the engine and sends it', async () => {
    templates.duplicate.mockResolvedValue({ id: 'new' } as never);
    await page();
    fireEvent.click(
      within(rowOf('Serpent Google')).getByText(translate('researchProviderTemplates.duplicate')),
    );
    const dialog = await screen.findByRole('dialog');
    const engine = within(dialog).getByRole('combobox') as HTMLSelectElement;
    // The copy starts on an engine other than the source's own (google).
    expect(engine.value).toBe('bing');
    fireEvent.click(
      within(dialog)
        .getAllByText(translate('researchProviderTemplates.duplicate'))
        .at(-1) as HTMLElement,
    );

    await waitFor(() =>
      expect(templates.duplicate).toHaveBeenCalledWith('a', {
        name: 'Serpent Google 2',
        engineId: 'bing',
      }),
    );
  });

  it('gives a non-admin no switch to press, no key button and no template call', async () => {
    auth.isAdmin = false;
    await page();
    for (const toggle of screen.getAllByRole('switch')) {
      expect(toggle).toBeDisabled();
    }
    expect(
      screen.queryByRole('button', {
        name: translate('researchProviderTemplates.vendorSetKey', { vendor: 'Serpent' }),
      }),
    ).toBeNull();
    expect(templates.listTemplates).not.toHaveBeenCalled();
  });
});
