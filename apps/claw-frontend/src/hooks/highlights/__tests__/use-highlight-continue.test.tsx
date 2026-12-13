import { HighlightJobStatus } from '@claw/shared-types';
import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHighlightContinue } from '@/hooks/highlights/use-highlight-continue';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { englishT, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';
import { showToast } from '@/utilities/toast.utility';

import { createHighlightWrapper } from './highlight-query-wrapper';

const push = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { continueJob: vi.fn() },
}));

const continueJob = vi.mocked(highlightRepository.continueJob);

function refusal(status: number): Error {
  return Object.assign(new Error('refused'), { status });
}

function setup(): {
  client: QueryClient;
  result: { current: ReturnType<typeof useHighlightContinue> };
} {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const { result } = renderHook(() => useHighlightContinue('job-1', englishT), {
    wrapper: createHighlightWrapper(client),
  });
  return { client, result };
}

describe('useHighlightContinue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the same job running again and invalidates the lists', async () => {
    const running = highlightJob({ status: HighlightJobStatus.QUEUED });
    continueJob.mockResolvedValue(running);
    const { client, result } = setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    act(() => result.current.continueJob());
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    expect(continueJob).toHaveBeenCalledWith('job-1');
    expect(client.getQueryData(queryKeys.highlights.job('job-1'))).toEqual(running);
    expect(invalidate).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it.each([409, 422])('falls back to the wizard when the server answers %i', async (status) => {
    continueJob.mockRejectedValue(refusal(status));
    const { result } = setup();
    act(() => result.current.continueJob());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/highlights/new?retry=job-1'));
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('shows an error and stays on the page for any other failure', async () => {
    continueJob.mockRejectedValue(refusal(503));
    const { result } = setup();
    act(() => result.current.continueJob());
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });
});
