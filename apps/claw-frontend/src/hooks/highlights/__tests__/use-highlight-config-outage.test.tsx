// With the service down the Highlight page sat on "Loading..." and re-requested without end: a card mounted after
// the failure refetched the config, the page went back to the spinner, unmounted the card, and mounted it again.
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useLiveConfig } from '@/hooks/live/use-live-config';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { liveRepository } from '@/repositories/live/live.repository';

import { createHighlightWrapper } from './highlight-query-wrapper';

describe.each([
  ['highlights', useHighlightConfig, highlightRepository],
  ['live', useLiveConfig, liveRepository],
] as const)('the %s config read while its service is down', (_name, useConfig, repository) => {
  const getConfig = vi.spyOn(repository, 'getConfig');

  beforeEach(() => {
    getConfig.mockReset();
    getConfig.mockRejectedValue(new Error('502'));
  });

  it('is not asked again, nor put back to loading, when another reader mounts', async () => {
    const wrapper = createHighlightWrapper();
    const first = renderHook(() => useConfig(), { wrapper });
    await waitFor(() => expect(first.result.current.isError).toBe(true));

    const later = renderHook(() => useConfig(), { wrapper });

    expect(later.result.current.isLoading).toBe(false);
    expect(later.result.current.isError).toBe(true);
    expect(getConfig).toHaveBeenCalledTimes(1);
  });

  it('is asked again when the reader presses Retry', async () => {
    const view = renderHook(() => useConfig(), { wrapper: createHighlightWrapper() });
    await waitFor(() => expect(view.result.current.isError).toBe(true));

    view.result.current.retry();

    await waitFor(() => expect(getConfig).toHaveBeenCalledTimes(2));
  });
});
