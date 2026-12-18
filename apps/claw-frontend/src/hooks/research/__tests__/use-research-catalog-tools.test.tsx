import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import { ResearchReadingBlockError } from '@/enums/research-reading-block-error.enum';
import { useResearchCatalogImport } from '@/hooks/research/use-research-catalog-import';
import { useResearchCatalogProbeRuns } from '@/hooks/research/use-research-catalog-probe-runs';
import { useResearchReadingBlocks } from '@/hooks/research/use-research-reading-blocks';
import { researchCatalogToolsRepository as repo } from '@/repositories/research/research-catalog-tools.repository';
import { ApiClientError } from '@/services/shared/api-client';

vi.mock('@/repositories/research/research-catalog-tools.repository', () => ({
  researchCatalogToolsRepository: {
    importProbes: vi.fn(),
    listRuns: vi.fn(),
    startRun: vi.fn(),
    cancelRun: vi.fn(),
    listBlocks: vi.fn(),
    addBlock: vi.fn(),
    removeBlock: vi.fn(),
  },
}));

function wrapper({ children }: { children: ReactNode }): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const LINE = '{"domain":"a.example","verdict":"READ_LIVE"}';

describe('useResearchCatalogImport', () => {
  beforeEach(() => vi.clearAllMocks());

  it('previews, then imports, and reports a refused scan', async () => {
    vi.mocked(repo.importProbes).mockResolvedValue({
      received: 1,
      updated: 1,
      unknownDomains: [],
      rejected: 0,
    });
    const { result } = renderHook(() => useResearchCatalogImport(), { wrapper });
    act(() => result.current.setText(LINE));

    await act(() => result.current.preview());
    expect(result.current.outcome).toBe(ResearchCatalogImportOutcome.PREVIEWED);
    expect(vi.mocked(repo.importProbes).mock.calls[0]?.[1]).toBe(true);

    await act(() => result.current.importNow());
    expect(result.current.outcome).toBe(ResearchCatalogImportOutcome.IMPORTED);

    vi.mocked(repo.importProbes).mockRejectedValue(
      new ApiClientError({ message: 'x', status: 422 }),
    );
    await act(() => result.current.importNow());
    expect(result.current.outcome).toBe(ResearchCatalogImportOutcome.REFUSED);
  });

  it('sends nothing when a line has a problem, and clears', async () => {
    const { result } = renderHook(() => useResearchCatalogImport(), { wrapper });
    act(() => result.current.setText('not json'));
    await act(() => result.current.preview());

    expect(repo.importProbes).not.toHaveBeenCalled();
    expect(result.current.parse?.errors.length).toBeGreaterThan(0);
    act(() => result.current.clear());
    expect(result.current.text).toBe('');
    expect(result.current.parse).toBeNull();
  });

  it('reads a chosen file into the text', async () => {
    const { result } = renderHook(() => useResearchCatalogImport(), { wrapper });
    await act(() => result.current.loadFile(new File([LINE], 'p.jsonl')));
    expect(result.current.text).toBe(LINE);
  });
});

describe('useResearchCatalogProbeRuns', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the latest active run, starts with an upper-case country and cancels it', async () => {
    vi.mocked(repo.listRuns).mockResolvedValue([{ id: 'r1', status: 'RUNNING' } as never]);
    vi.mocked(repo.startRun).mockResolvedValue({ id: 'r2' } as never);
    vi.mocked(repo.cancelRun).mockResolvedValue({ id: 'r1' } as never);
    const { result } = renderHook(() => useResearchCatalogProbeRuns(true), { wrapper });
    await waitFor(() => expect(result.current.isActive).toBe(true));

    await act(() => result.current.start(' eg '));
    await act(() => result.current.cancel());

    expect(vi.mocked(repo.startRun).mock.calls[0]?.[0]).toEqual({ country: 'EG' });
    expect(vi.mocked(repo.cancelRun).mock.calls[0]?.[0]).toBe('r1');
  });

  it('keeps going when a start fails', async () => {
    vi.mocked(repo.listRuns).mockResolvedValue([]);
    vi.mocked(repo.startRun).mockRejectedValue(new Error('409'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(() => useResearchCatalogProbeRuns(true), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(() => result.current.start(''));
    await waitFor(() => expect(result.current.startFailed).toBe(true));
    await act(() => result.current.cancel());
    expect(repo.cancelRun).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('useResearchReadingBlocks', () => {
  beforeEach(() => vi.clearAllMocks());

  it('adds, names a duplicate, and removes', async () => {
    vi.mocked(repo.listBlocks).mockResolvedValue([]);
    vi.mocked(repo.addBlock).mockResolvedValue({ id: 'b1' } as never);
    vi.mocked(repo.removeBlock).mockResolvedValue();
    const { result } = renderHook(() => useResearchReadingBlocks(true), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.setField('domain', ' a.example '));
    act(() => result.current.setField('reason', 'asked'));
    await act(() => result.current.add());
    expect(vi.mocked(repo.addBlock).mock.calls[0]?.[0]).toEqual({
      domain: 'a.example',
      reason: 'asked',
    });

    vi.mocked(repo.addBlock).mockRejectedValue(new ApiClientError({ message: 'x', status: 409 }));
    await act(() => result.current.add());
    expect(result.current.error).toBe(ResearchReadingBlockError.EXISTS);

    vi.mocked(repo.removeBlock).mockRejectedValue(new Error('x'));
    await act(() => result.current.remove({ id: 'b1' } as never));
    expect(result.current.error).toBe(ResearchReadingBlockError.FAILED);
  });
});
