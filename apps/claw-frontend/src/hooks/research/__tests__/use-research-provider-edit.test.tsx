import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RESEARCH_PROVIDER_ERROR_KEYS } from '@/constants/research-provider-edit.constants';
import { ResearchProviderKind } from '@/enums/research-provider-kind.enum';
import { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import { useResearchProviderEdit } from '@/hooks/research/use-research-provider-edit';
import { researchRepository } from '@/repositories/research/research.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { SanitizedResearchProvider } from '@/types';

vi.mock('@/repositories/research/research.repository', () => ({
  researchRepository: { updateProvider: vi.fn() },
}));

const updateProvider = vi.mocked(researchRepository.updateProvider);

const provider: SanitizedResearchProvider = {
  id: 'p1',
  kind: ResearchProviderKind.TAVILY,
  name: 'Tavily Main',
  description: null,
  baseUrl: 'https://api.example.com',
  hasSecret: true,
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
};

function wrapper(): (props: { children: ReactNode }) => ReactElement {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function setup(providers: SanitizedResearchProvider[] = [provider]) {
  return renderHook(
    ({ list }: { list: SanitizedResearchProvider[] }) => useResearchProviderEdit(list, true),
    { wrapper: wrapper(), initialProps: { list: providers } },
  );
}

beforeEach(() => {
  updateProvider.mockReset();
});

describe('useResearchProviderEdit', () => {
  it('sends only the changed field and closes on success', async () => {
    updateProvider.mockResolvedValue(provider);
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('priority', '7'));
    await act(async () => result.current.submit());
    expect(updateProvider).toHaveBeenCalledWith('p1', { priority: 7 });
    expect(result.current.editing).toBeNull();
  });

  it('does not call the service when nothing changed', async () => {
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    await act(async () => result.current.submit());
    expect(updateProvider).not.toHaveBeenCalled();
    expect(result.current.errorKey).toBe(RESEARCH_PROVIDER_ERROR_KEYS.nothingChanged);
  });

  it('refuses invalid values before any request', async () => {
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('timeoutMs', '5'));
    await act(async () => result.current.submit());
    expect(updateProvider).not.toHaveBeenCalled();
    expect(result.current.errorKey).toBe(RESEARCH_PROVIDER_ERROR_KEYS.timeout);
  });

  it('ignores a second submit while the first is running (double submit)', async () => {
    let release: (value: SanitizedResearchProvider) => void = () => undefined;
    updateProvider.mockImplementation(
      () => new Promise<SanitizedResearchProvider>((resolve) => (release = resolve)),
    );
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('name', 'Renamed'));
    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = result.current.submit();
      void result.current.submit();
    });
    expect(updateProvider).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(provider);
      await first;
    });
  });

  it('shows a translated key, never the server text, for a taken name (409)', async () => {
    updateProvider.mockRejectedValue(new ApiClientError({ message: 'raw text', status: 409 }));
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('name', 'Taken'));
    await act(async () => result.current.submit());
    expect(result.current.errorKey).toBe(RESEARCH_PROVIDER_ERROR_KEYS.nameTaken);
    expect(result.current.editing).not.toBeNull();
    expect(result.current.isGone).toBe(false);
  });

  it('shows the invalid sentence for a 400', async () => {
    updateProvider.mockRejectedValue(new ApiClientError({ message: 'raw', status: 400 }));
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('enabled', false));
    await act(async () => result.current.submit());
    expect(result.current.errorKey).toBe(RESEARCH_PROVIDER_ERROR_KEYS.invalid);
  });

  it('marks the provider gone on a 404 and stops further saves', async () => {
    updateProvider.mockRejectedValue(new ApiClientError({ message: 'raw', status: 404 }));
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('name', 'Renamed'));
    await act(async () => result.current.submit());
    expect(result.current.isGone).toBe(true);
    await act(async () => result.current.submit());
    expect(updateProvider).toHaveBeenCalledTimes(1);
  });

  it('notices a provider that vanished from the refreshed list while the dialog is open', () => {
    const { result, rerender } = setup();
    act(() => result.current.openEdit(provider));
    expect(result.current.isGone).toBe(false);
    rerender({ list: [] });
    expect(result.current.isGone).toBe(true);
    expect(result.current.errorKey).toBe(RESEARCH_PROVIDER_ERROR_KEYS.gone);
  });

  it('sends a typed key as a secret config and nothing else', async () => {
    updateProvider.mockResolvedValue(provider);
    const { result } = setup();
    act(() => result.current.openEdit(provider));
    act(() => result.current.setField('apiKey', 'fresh-key'));
    await act(async () => result.current.submit());
    expect(updateProvider).toHaveBeenCalledWith('p1', { secretConfig: { apiKey: 'fresh-key' } });
  });
});
