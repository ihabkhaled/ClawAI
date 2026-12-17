import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { ResearchProviderTemplate } from '@/types/research-provider-template.types';

import { useResearchTemplateDialog } from '../use-research-template-dialog';
import { useResearchVendorKeyDialog } from '../use-research-vendor-key-dialog';

vi.mock('@/repositories/research/research-template.repository', () => ({
  researchTemplateRepository: {
    createFromTemplate: vi.fn(),
    tryProvider: vi.fn(),
    setVendorKey: vi.fn(),
  },
}));

const repo = vi.mocked(researchTemplateRepository);
const KEY = 'fake-credential-1';

const templates: ResearchProviderTemplate[] = [
  {
    id: 't1',
    slug: 'serpent-web',
    vendor: 'serpent',
    label: 'Web search',
    description: null,
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://vendor.example',
    engines: [{ id: 'google', label: 'Google' }],
    needsKey: true,
    blank: false,
    isSystem: true,
    timeoutMs: 15_000,
    defaultPriority: 100,
    costMicroUsdPerCall: null,
  },
];

function wrapper({ children }: { children: ReactNode }): React.ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useResearchTemplateDialog: template, name, key, then a try', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('saves, clears the key from the form, and shows the try result', async () => {
    repo.createFromTemplate.mockResolvedValue({ id: 'new1' } as never);
    repo.tryProvider.mockResolvedValue({
      ok: true,
      latencyMs: 40,
      query: 'q',
      results: [{ title: 'A', url: 'https://a.example', snippet: null }],
    });
    const { result } = renderHook(() => useResearchTemplateDialog(templates), { wrapper });

    act(() => result.current.chooseTemplate('t1'));
    act(() => result.current.setField('apiKey', KEY));
    expect(result.current.canSubmit).toBe(true);
    await act(async () => {
      await result.current.submit();
    });

    expect(repo.createFromTemplate).toHaveBeenCalledWith({
      templateId: 't1',
      name: 'Web search Google',
      apiKey: KEY,
      engineId: 'google',
    });
    expect(repo.tryProvider).toHaveBeenCalledWith('new1');
    expect(result.current.form.apiKey).toBe('');
    expect(result.current.tryResult?.results).toHaveLength(1);
    expect(JSON.stringify(result.current.tryResult)).not.toContain(KEY);
  });

  it('answers a taken name with a fixed sentence and keeps the form open', async () => {
    repo.createFromTemplate.mockRejectedValue(
      new ApiClientError({ message: 'Name raw text', status: 409 }),
    );
    const { result } = renderHook(() => useResearchTemplateDialog(templates), { wrapper });
    act(() => result.current.chooseTemplate('t1'));
    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.errorKey).toBe('researchProviderTemplates.errors.nameTaken');
    expect(result.current.tryResult).toBeNull();
    expect(repo.tryProvider).not.toHaveBeenCalled();
  });

  it('refuses a broken mapping before anything is sent', async () => {
    const { result } = renderHook(() => useResearchTemplateDialog(templates), { wrapper });
    act(() => result.current.chooseTemplate('t1'));
    act(() => result.current.setField('mappingJson', '{oops'));
    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.errorKey).toBe('researchProviderTemplates.errors.mappingJson');
    expect(repo.createFromTemplate).not.toHaveBeenCalled();
  });
});

describe('useResearchVendorKeyDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends one key for one vendor, reports the count and clears the key', async () => {
    repo.setVendorKey.mockResolvedValue({ vendor: 'serpent', updated: 5, enabled: 3 });
    const { result } = renderHook(() => useResearchVendorKeyDialog(templates), { wrapper });

    expect(result.current.vendors).toEqual(['serpent']);
    act(() => result.current.setVendor('serpent'));
    act(() => result.current.setApiKey(KEY));
    act(() => result.current.setEnableDefaults(true));
    await act(async () => {
      await result.current.submit();
    });

    expect(repo.setVendorKey).toHaveBeenCalledWith({
      vendor: 'serpent',
      apiKey: KEY,
      enableDefaults: true,
    });
    expect(result.current.updated).toBe(5);
    expect(result.current.apiKey).toBe('');
  });
});
