import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchProviderPurpose } from '@/enums/research-provider-catalogue.enum';
import type * as KindsHooks from '@/hooks/research/use-research-provider-kinds';
import { researchProviderKindsRepository } from '@/repositories/research/research-provider-kinds.repository';

// The global test setup replaces this module with a fixed catalogue; this spec needs the real hooks.
const { useResearchProviderKinds, useResearchProviderKindDetails } = await vi.importActual<
  typeof KindsHooks
>('@/hooks/research/use-research-provider-kinds');

vi.mock('@/repositories/research/research-provider-kinds.repository', () => ({
  researchProviderKindsRepository: { list: vi.fn(), details: vi.fn() },
}));

const list = vi.mocked(researchProviderKindsRepository.list);
const details = vi.mocked(researchProviderKindsRepository.details);

function wrapper(): (props: { children: ReactNode }) => ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('the served provider kinds hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('serve the labels, and an empty list while loading or when the read fails', async () => {
    list.mockResolvedValue([
      { kind: 'EXA', label: 'Exa', brand: 'Exa', purpose: ResearchProviderPurpose.SEARCH },
    ]);
    const { result } = renderHook(() => useResearchProviderKinds(), { wrapper: wrapper() });

    expect(result.current.kinds).toEqual([]);
    await waitFor(() => expect(result.current.kinds).toHaveLength(1));

    list.mockRejectedValue(new Error('down'));
    const failed = renderHook(() => useResearchProviderKinds(), { wrapper: wrapper() });
    await waitFor(() => expect(failed.result.current.isLoading).toBe(false));
    expect(failed.result.current.kinds).toEqual([]);
  });

  it('the admin details are not read unless asked for', async () => {
    details.mockResolvedValue([]);
    renderHook(() => useResearchProviderKindDetails(false), { wrapper: wrapper() });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(details).not.toHaveBeenCalled();

    renderHook(() => useResearchProviderKindDetails(true), { wrapper: wrapper() });
    await waitFor(() => expect(details).toHaveBeenCalledTimes(1));
  });
});
