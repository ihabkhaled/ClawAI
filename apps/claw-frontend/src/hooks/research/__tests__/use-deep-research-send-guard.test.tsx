import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DeepResearchGateKind,
  DeepResearchPreflightWarning,
} from '@/enums/deep-research-chat.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchSendGuard } from '@/hooks/research/use-deep-research-send-guard';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchPreflight } from '@/types/deep-research-chat.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const preflightMock = vi.hoisted(() => vi.fn());
const surfaceMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => vi.fn());
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { error: toastMock, apiError: vi.fn() },
}));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { preflight: preflightMock, surfacePreflight: surfaceMock },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));

const clean: DeepResearchPreflight = {
  provider: 'p',
  model: 'm',
  contextWindowTokens: 128_000,
  maxOutputTokens: 16_000,
  warnings: [],
  estimatedTokens: 30_000,
  remainingTokens: null,
  fits: true,
};

const eligibility = (remaining: number): DeepResearchEligibility => ({
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 5 - remaining,
  pricesSet: true,
  allowance: {
    size: 'STANDARD',
    limit: 5,
    used: 5 - remaining,
    remaining,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 4_000_000,
    exempt: false,
    blockedBy: null,
  },
});

const model = { provider: 'p', model: 'm', displayName: 'M' };

function setup(
  data: DeepResearchEligibility,
  selected: typeof model | null = model,
  moreModels?: Array<{ provider: string; model: string }>,
) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.deepResearch.eligibility(), data);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useDeepResearchSendGuard({ selectedModel: selected, moreModels }), {
    wrapper,
  });
}

const deep = { mode: ResearchMode.DEEP };
const SUBJECT = { topic: 'How do heat pumps age?' };

describe('the Deep research send guard', () => {
  beforeEach(() => {
    preflightMock.mockReset();
    preflightMock.mockResolvedValue(clean);
    surfaceMock.mockReset();
  });

  it('on a surface asks about EVERY model once and names each weak one', async () => {
    surfaceMock.mockResolvedValue({
      models: [
        { provider: 'p', model: 'strong', runs: 1, warnings: [], estimatedTokens: 30_000 },
        {
          provider: 'q',
          model: 'weak-a',
          runs: 1,
          warnings: [DeepResearchPreflightWarning.SMALL_CONTEXT],
          estimatedTokens: 30_000,
        },
        {
          provider: 'r',
          model: 'weak-b',
          runs: 1,
          warnings: [DeepResearchPreflightWarning.UNKNOWN_LIMITS],
          estimatedTokens: 30_000,
        },
      ],
      estimatedTokens: 90_000,
      remainingTokens: null,
      fits: true,
    });
    const { result } = setup(eligibility(3), { ...model, model: 'strong' }, [
      { provider: 'q', model: 'weak-a' },
      { provider: 'r', model: 'weak-b' },
      { provider: 'q', model: 'weak-a' },
    ]);
    act(() => {
      result.current.intercept(deep, vi.fn(), SUBJECT);
    });
    await waitFor(() => expect(result.current.gate?.kind).toBe(DeepResearchGateKind.WARN));
    expect(surfaceMock).toHaveBeenCalledWith([
      { provider: 'p', model: 'strong' },
      { provider: 'q', model: 'weak-a' },
      { provider: 'r', model: 'weak-b' },
    ]);
    expect(preflightMock).not.toHaveBeenCalled();
    expect(result.current.gate?.notices).toEqual([
      { key: 'deepResearchChat.gate.weakModelName', params: { model: 'weak-a' } },
      { key: 'deepResearchChat.gate.weakModel' },
      { key: 'deepResearchChat.gate.weakModelName', params: { model: 'weak-b' } },
      { key: 'deepResearchChat.gate.unknownLimits' },
    ]);
  });

  it('on a surface warns when the sum of all runs passes the allowance', async () => {
    surfaceMock.mockResolvedValue({
      models: [{ provider: 'p', model: 'm', runs: 1, warnings: [], estimatedTokens: 60_000 }],
      estimatedTokens: 120_000,
      remainingTokens: 100_000,
      fits: false,
    });
    const { result } = setup(eligibility(3), model, [{ provider: 'q', model: 'n' }]);
    act(() => {
      result.current.intercept(deep, vi.fn(), SUBJECT);
    });
    await waitFor(() =>
      expect(result.current.gate?.notices.map((n) => n.key)).toEqual([
        'deepResearchChat.gate.allowanceShort',
      ]),
    );
  });

  it('says a too-short question is too short, instead of sending it to be refused', () => {
    const send = vi.fn();
    const { result } = setup(eligibility(3));
    expect(result.current.intercept(deep, send, { topic: ' show me ' })).toBe(true);
    expect(toastMock).toHaveBeenCalledWith({
      title: 'common.error',
      description: 'validation.tooShort',
    });
    expect(send).not.toHaveBeenCalled();
    expect(preflightMock).not.toHaveBeenCalled();
    expect(result.current.isOpen).toBe(false);
  });

  it('lets every other mode go straight through, without asking the server', () => {
    const send = vi.fn();
    const { result } = setup(eligibility(3));
    expect(result.current.intercept({ mode: ResearchMode.AUTO }, send, SUBJECT)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(preflightMock).not.toHaveBeenCalled();
  });

  it('sends at once, with no consent, when the preflight is clean and the job is included', async () => {
    const send = vi.fn();
    const { result } = setup(eligibility(3));
    expect(result.current.intercept(deep, send, SUBJECT)).toBe(true);
    await waitFor(() => expect(send).toHaveBeenCalledWith(null));
    expect(preflightMock).toHaveBeenCalledWith('p', 'm');
    expect(result.current.isOpen).toBe(false);
  });

  it('holds the send behind a model warning, then sends unpaid on confirm', async () => {
    preflightMock.mockResolvedValue({
      ...clean,
      warnings: [DeepResearchPreflightWarning.SMALL_CONTEXT],
    });
    const send = vi.fn();
    const { result } = setup(eligibility(3));
    act(() => {
      result.current.intercept(deep, send, SUBJECT);
    });
    await waitFor(() => expect(result.current.gate?.kind).toBe(DeepResearchGateKind.WARN));
    expect(send).not.toHaveBeenCalled();
    act(() => result.current.confirm());
    expect(send).toHaveBeenCalledWith(null);
  });

  it('warns when the remaining AI allowance cannot cover a report', async () => {
    preflightMock.mockResolvedValue({ ...clean, fits: false, remainingTokens: 10 });
    const { result } = setup(eligibility(3));
    act(() => {
      result.current.intercept(deep, vi.fn(), SUBJECT);
    });
    await waitFor(() =>
      expect(result.current.gate?.notices.map((n) => n.key)).toEqual([
        'deepResearchChat.gate.allowanceShort',
      ]),
    );
  });

  it('asks every time for a paid job and sends with the price the user saw', async () => {
    const send = vi.fn();
    const { result } = setup(eligibility(0));
    act(() => {
      result.current.intercept(deep, send, SUBJECT);
    });
    await waitFor(() => expect(result.current.gate?.kind).toBe(DeepResearchGateKind.PAID));
    expect(result.current.gate).toMatchObject({ price: '$1.00', priceMicroUsd: 1_000_000 });
    act(() => result.current.confirm());
    expect(send).toHaveBeenCalledWith(1_000_000);
  });

  it('skips the preflight for AUTO (no picked model) and still asks for the paid consent', async () => {
    const { result } = setup(eligibility(0), null);
    act(() => {
      result.current.intercept(deep, vi.fn(), SUBJECT);
    });
    await waitFor(() => expect(result.current.gate?.kind).toBe(DeepResearchGateKind.PAID));
    expect(preflightMock).not.toHaveBeenCalled();
  });

  it('still goes on when the preflight itself fails', async () => {
    preflightMock.mockRejectedValue(new Error('down'));
    const send = vi.fn();
    const { result } = setup(eligibility(3));
    act(() => {
      result.current.intercept(deep, send, SUBJECT);
    });
    await waitFor(() => expect(send).toHaveBeenCalledWith(null));
  });

  it('a double click on Send asks once, and a double click on confirm sends once', async () => {
    const send = vi.fn();
    const { result } = setup(eligibility(0));
    act(() => {
      result.current.intercept(deep, send, SUBJECT);
      result.current.intercept(deep, send, SUBJECT);
    });
    await waitFor(() => expect(result.current.isOpen).toBe(true));
    expect(preflightMock).toHaveBeenCalledTimes(1);
    act(() => {
      result.current.confirm();
      result.current.confirm();
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the box is closed', async () => {
    const send = vi.fn();
    const { result } = setup(eligibility(0));
    act(() => {
      result.current.intercept(deep, send, SUBJECT);
    });
    await waitFor(() => expect(result.current.isOpen).toBe(true));
    act(() => result.current.close());
    act(() => result.current.confirm());
    expect(send).not.toHaveBeenCalled();
    expect(result.current.isOpen).toBe(false);
  });
});

describe('confirming a bought budget', () => {
  it('sends the budget as the price agreed to, with the choice', async () => {
    const client = new QueryClient();
    const terms = {
      minMicroUsd: 1_000_000,
      maxMicroUsd: 10_000_000,
      defaultMicroUsd: 2_000_000,
    };
    const data = eligibility(0);
    client.setQueryData(queryKeys.deepResearch.eligibility(), {
      ...data,
      allowance: { ...data.allowance, budget: terms },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => useDeepResearchSendGuard({ selectedModel: null, knownPreflight: null }),
      { wrapper },
    );
    const send = vi.fn();
    act(() => {
      result.current.intercept({ mode: ResearchMode.DEEP }, send, SUBJECT);
    });
    await waitFor(() => expect(result.current.gate?.budget?.initialMicroUsd).toBe(2_000_000));
    act(() => result.current.confirm({ budgetMicroUsd: 6_000_000 }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(6_000_000, { budgetMicroUsd: 6_000_000 });
  });
});
