import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchDisclosureCategory } from '@/enums/deep-research.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import { useDeepResearchSurfaceSend } from '@/hooks/research/use-deep-research-surface-send';
import { queryKeys } from '@/repositories/shared/query-keys';

const checkMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => vi.fn());
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: {
    checkDisclosure: checkMock,
    preflight: vi.fn(async () => null),
    surfacePreflight: vi.fn(async () => null),
  },
}));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { apiError: toastMock, error: toastMock, success: vi.fn() },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'de', t: (key: string) => key }),
}));

const flagged = {
  findings: [{ category: DeepResearchDisclosureCategory.PERSONAL, excerpt: 'ja…' }],
  revision: 'r1',
  recipients: [],
  sendAsWrittenAllowed: true,
  redacted: { topic: 'Who owns [removed]?', questions: [], focus: '[removed]' },
};
const clean = { ...flagged, findings: [] };
const deep = { mode: ResearchMode.DEEP };

const wrapperWith = (disclosureCheck: boolean) => {
  const client = new QueryClient();
  client.setQueryData(queryKeys.deepResearch.eligibility(), { disclosureCheck, allowance: null });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
};

const guardWith = (on = true) =>
  renderHook(() => useDeepResearchSendGuard({ selectedModel: null }), { wrapper: wrapperWith(on) });

const subject = () => ({ topic: 'Who owns this address?', onRedacted: vi.fn() });

describe('the privacy step before a Deep research send', () => {
  beforeEach(() => {
    checkMock.mockReset();
    checkMock.mockResolvedValue(flagged);
    toastMock.mockReset();
  });

  it('holds a flagged send, then sends it with consent for exactly that revision', async () => {
    const guard = guardWith();
    const send = vi.fn();
    act(() => {
      guard.result.current.intercept(deep, send, subject());
    });
    await waitFor(() => expect(guard.result.current.disclosure.check).not.toBeNull());
    expect(guard.result.current.isOpen).toBe(true);
    expect(send).not.toHaveBeenCalled();

    act(() => guard.result.current.disclosure.authorize('de'));

    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send).toHaveBeenCalledWith(null, {
      disclosureConsent: { revision: 'r1', locale: 'de' },
    });
  });

  it('removes the details from the draft and sends nothing', async () => {
    const guard = guardWith();
    const send = vi.fn();
    const asked = subject();
    act(() => {
      guard.result.current.intercept(deep, send, asked);
    });
    await waitFor(() => expect(guard.result.current.disclosure.check).not.toBeNull());

    act(() => guard.result.current.disclosure.remove());

    expect(asked.onRedacted).toHaveBeenCalledWith(flagged.redacted);
    expect(send).not.toHaveBeenCalled();
    expect(guard.result.current.isOpen).toBe(false);
  });

  it('can be closed and asked again', async () => {
    const guard = guardWith();
    const send = vi.fn();
    act(() => {
      guard.result.current.intercept(deep, send, subject());
    });
    await waitFor(() => expect(guard.result.current.disclosure.check).not.toBeNull());
    act(() => guard.result.current.disclosure.close());
    act(() => {
      guard.result.current.intercept(deep, send, subject());
    });
    await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(2));
  });

  it('goes straight on when nothing is found', async () => {
    checkMock.mockResolvedValue(clean);
    const guard = guardWith();
    const send = vi.fn();
    act(() => {
      guard.result.current.intercept(deep, send, subject());
    });
    await waitFor(() => expect(send).toHaveBeenCalledWith(null));
  });

  it('asks nothing while the server says the check is off', async () => {
    const guard = guardWith(false);
    const send = vi.fn();
    act(() => {
      guard.result.current.intercept(deep, send, subject());
    });
    await waitFor(() => expect(send).toHaveBeenCalledWith(null));
    expect(checkMock).not.toHaveBeenCalled();
  });

  it('keeps the send and says so when the check fails', async () => {
    checkMock.mockRejectedValue(new Error('offline'));
    const guard = guardWith();
    const send = vi.fn();
    act(() => {
      guard.result.current.intercept(deep, send, subject());
    });
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(send).not.toHaveBeenCalled();
  });

  it('carries the consent out of a surface send, and checks its focus too', async () => {
    const onFocusRedacted = vi.fn();
    const hook = renderHook(
      () =>
        useDeepResearchSurfaceSend({
          selectedModel: null,
          research: { mode: ResearchMode.DEEP, focus: 'their salary' },
          onFocusRedacted,
        }),
      { wrapper: wrapperWith(true) },
    );
    const run = vi.fn();
    const asked = subject();
    act(() => {
      hook.result.current.guardedSend(run, asked);
    });
    await waitFor(() => expect(hook.result.current.deepResearchGate.open).toBe(true));
    expect(checkMock).toHaveBeenCalledWith({
      topic: asked.topic,
      questions: [],
      focus: 'their salary',
    });

    act(() => hook.result.current.deepResearchGate.disclosure?.authorize('de'));

    await waitFor(() => expect(run).toHaveBeenCalled());
    expect(run.mock.calls[0]?.[0]).toMatchObject({
      disclosureConsent: { revision: 'r1', locale: 'de' },
    });
  });
});
