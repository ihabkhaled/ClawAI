import { HighlightVisibility, HighlightYoutubeAvailability } from '@claw/shared-types';
import type { HighlightJobDetail, HighlightProbeResponse } from '@claw/shared-types';
import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightDeclarationAnswer, HighlightPublishBlocker } from '@/enums/highlight.enum';
import { useHighlightStart } from '@/hooks/highlights/use-highlight-start';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { HighlightStartInput } from '@/types/highlight.types';
import {
  englishT,
  highlightConfig,
  highlightEstimate,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

import { createHighlightWrapper } from './highlight-query-wrapper';

const push = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { createJob: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

const probe: HighlightProbeResponse = {
  probeToken: 'probe-1',
  expiresAt: '2026-11-29T01:00:00.000Z',
  platform: 'vimeo',
  watchUrl: 'https://vimeo.com/1',
  title: 't',
  durationMs: 1000,
  width: null,
  height: null,
  youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
};

const config = highlightConfig();
const baseForm = createHighlightForm(config, 'en');
const publicForm = {
  ...baseForm,
  publish: {
    ...baseForm.publish,
    autoUpload: true,
    visibility: HighlightVisibility.PUBLIC,
    accountId: 'acc',
    madeForKids: HighlightDeclarationAnswer.NO,
    paidPromotion: HighlightDeclarationAnswer.NO,
    syntheticMedia: HighlightDeclarationAnswer.NO,
  },
};

function input(overrides: Partial<HighlightStartInput> = {}): HighlightStartInput {
  return {
    config,
    probe,
    form: baseForm,
    estimate: highlightEstimate(),
    userId: 'u1',
    onPriceChanged: vi.fn(),
    onJobCreated: vi.fn(),
    t: englishT,
    ...overrides,
  };
}

function start(initial: HighlightStartInput) {
  return renderHook((props: HighlightStartInput) => useHighlightStart(props), {
    initialProps: initial,
    wrapper: createHighlightWrapper(),
  });
}

describe('useHighlightStart', () => {
  // Owner decision 2026-11-30: ClawAI pays a Free video, so there is nothing to approve.
  it('approves nothing, and can start, when ClawAI pays for the whole video', () => {
    const { result } = start(
      input({
        estimate: highlightEstimate({
          lowMicroUsd: 0,
          highMicroUsd: 0,
          modelsPaidByClawAi: true,
        }),
      }),
    );

    expect(result.current.approvedMaxMicroUsd).toBe(0);
    expect(result.current.canStart).toBe(true);
  });

  it('suggests the default maximum and refuses one below the estimate', () => {
    const { result } = start(input());
    expect(result.current.approvedMaxMicroUsd).toBe(50_000_000);
    expect(result.current.canStart).toBe(true);
    act(() => result.current.setApprovedText('1'));
    expect(result.current.approvedMaxMicroUsd).toBeNull();
    expect(result.current.canStart).toBe(false);
  });

  it('cannot start when the plan or the feature says no', () => {
    expect(
      start(input({ config: highlightConfig({ planAllowed: false }) })).result.current.canStart,
    ).toBe(false);
    expect(
      start(input({ config: highlightConfig({ featureAvailable: false }) })).result.current
        .canStart,
    ).toBe(false);
  });

  it('forgets the rights tick when another link is checked', () => {
    const { result, rerender } = start(input({ form: publicForm }));
    expect(result.current.blocker).toBe(HighlightPublishBlocker.NO_RIGHTS);
    act(() => result.current.setRightsAccepted(true));
    expect(result.current.blocker).toBeNull();
    rerender(input({ form: publicForm, probe: { ...probe, probeToken: 'probe-2' } }));
    expect(result.current.rightsAccepted).toBe(false);
  });

  it('starts at once with one keyed request: an automatic upload keeps the chosen visibility', async () => {
    vi.mocked(highlightRepository.createJob).mockResolvedValue(
      highlightJob({ id: 'new-job' }) as HighlightJobDetail,
    );
    const { result } = start(input({ form: publicForm }));
    act(() => result.current.setRightsAccepted(true));
    act(() => result.current.start());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/highlights/new-job'));
    const [request, key] = vi.mocked(highlightRepository.createJob).mock.calls[0] ?? [];
    expect(request?.publish).toMatchObject({
      autoUpload: true,
      visibility: HighlightVisibility.PUBLIC,
    });
    expect(request?.rights?.accepted).toBe(true);
    expect(key).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('reloads only the job list and the limits, never the price asked with the used token', async () => {
    vi.mocked(highlightRepository.createJob).mockResolvedValue(
      highlightJob({ id: 'new-job' }) as HighlightJobDetail,
    );
    const client = new QueryClient();
    const keys = {
      jobs: queryKeys.highlights.jobs(),
      config: queryKeys.highlights.config(),
      estimate: queryKeys.highlights.estimate('{"probeToken":"probe-1"}'),
    };
    for (const key of Object.values(keys)) {
      client.setQueryData(key, {});
    }
    const onJobCreated = vi.fn();
    const { result } = renderHook(() => useHighlightStart(input({ onJobCreated })), {
      wrapper: createHighlightWrapper(client),
    });
    act(() => result.current.start());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/highlights/new-job'));

    expect(client.getQueryState(keys.jobs)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.config)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.estimate)?.isInvalidated).toBe(false);
    // The upload behind this token is the job's now.
    expect(onJobCreated).toHaveBeenCalledWith('probe-1');
  });

  it('asks for a new quote and keeps the key when the price changed', async () => {
    vi.mocked(highlightRepository.createJob).mockRejectedValue(
      Object.assign(new Error('x'), { code: 'HIGHLIGHT_POLICY_CHANGED', status: 409 }),
    );
    const onPriceChanged = vi.fn();
    const { result } = start(input({ onPriceChanged }));
    act(() => result.current.start());
    await waitFor(() => expect(onPriceChanged).toHaveBeenCalled());
    act(() => result.current.start());
    await waitFor(() => expect(highlightRepository.createJob).toHaveBeenCalledTimes(2));
    const keys = vi.mocked(highlightRepository.createJob).mock.calls.map((call) => call[1]);
    expect(keys[0]).toBe(keys[1]);
    expect(result.current.error).toBe(
      'The prices or limits changed. Check the new estimate and start again.',
    );
  });
});
