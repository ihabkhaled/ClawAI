import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type * as NavigationModule from 'next/navigation';
import type { PropsWithChildren, ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ROUTES } from '@/constants';
import { DeepResearchApiCode, DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import { RepairType } from '@/enums/repair-type.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useBestOfNPage } from '@/hooks/chat/use-best-of-n-page';
import { useConsensusPage } from '@/hooks/chat/use-consensus-page';
import { useCostEnsemblePage } from '@/hooks/chat/use-cost-ensemble-page';
import { useDecomposePage } from '@/hooks/chat/use-decompose-page';
import { useEscalationPage } from '@/hooks/chat/use-escalation-page';
import { useInThreadCompare } from '@/hooks/chat/use-in-thread-compare';
import { useParallelComparePage } from '@/hooks/chat/use-parallel-compare-page';
import { usePipelinePage } from '@/hooks/chat/use-pipeline-page';
import { useRepairPage } from '@/hooks/chat/use-repair-page';
import { useRolePackPage } from '@/hooks/chat/use-role-pack-page';
import { useVerifyPage } from '@/hooks/chat/use-verify-page';
import { queryKeys } from '@/repositories/shared/query-keys';
import { signInTestUser, signOutTestUser } from '@/test/fixtures/signed-in-user.fixture';
import type { DeepResearchGateDialogProps } from '@/types/deep-research-chat.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import type * as UtilitiesModule from '@/utilities';
import type * as ToastModule from '@/utilities/toast.utility';

// Deep research on every surface that has the research dropdown (rules/59): Compare, in-thread Compare and the
// nine labs. Each one goes through the same guard, sends the same fields, and on `deepResearch: true` hands
// the run to the thread page instead of waiting for answers itself.

const hoisted = vi.hoisted(() => {
  const polled: unknown[] = [];
  return {
    polled,
    idlePoll: (extra: Record<string, unknown>) => (threadId: unknown) => {
      polled.push(threadId);
      return { isPolling: false, handleViewInThread: () => undefined, ...extra };
    },
    sendMock: vi.fn(),
    pushMock: vi.fn(),
    preflightMock: vi.fn(),
    surfacePreflightMock: vi.fn(),
    toastApiError: vi.fn(),
  };
});
const { sendMock, pushMock, preflightMock, surfacePreflightMock, toastApiError, polled } = hoisted;

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NavigationModule>()),
  useRouter: () => ({ push: hoisted.pushMock }),
}));

// Every send route answers through the one mock; the key says which route was used.
vi.mock('@/repositories/chat/chat.repository', () => {
  const route = (name: string) => (data: unknown) => hoisted.sendMock(name, data);
  return {
    chatRepository: {
      sendParallel: route('parallel'),
      sendConsensus: route('consensus'),
      sendEscalationChain: route('escalation'),
      repairMessage: route('repair'),
      decomposeTask: route('decompose'),
      bestOfNMessage: route('best-of-n'),
      sendVerify: route('verify'),
      sendPipeline: route('pipeline'),
      sendCostEnsemble: route('cost-ensemble'),
      sendRolePack: route('role-pack'),
    },
  };
});

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: {
    preflight: hoisted.preflightMock,
    surfacePreflight: hoisted.surfacePreflightMock,
  },
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (k: string) => k }),
}));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ locale: 'en', t: (k: string) => k }),
}));
vi.mock('@/hooks/files/use-files', () => ({ useFiles: () => ({ files: [] }) }));
vi.mock('@/hooks/chat/use-judge-model-options', () => ({
  useJudgeModelOptions: () => ({ options: [], isLoading: false }),
}));
vi.mock('@/hooks/research/use-research-providers', () => ({
  useResearchProviders: () => ({ providers: [], isLoading: false, isError: false, error: null }),
}));

vi.mock('@/hooks/chat/use-consensus-poll', () => ({
  useConsensusPoll: hoisted.idlePoll({
    synthesisMessage: null,
    isSynthesisReady: false,
    isConsensusError: false,
  }),
}));
vi.mock('@/hooks/chat/use-escalation-poll', () => ({
  useEscalationPoll: hoisted.idlePoll({
    synthesisMessage: null,
    isSynthesisReady: false,
    isEscalationError: false,
  }),
}));
vi.mock('@/hooks/chat/use-repair-poll', () => ({
  useRepairPoll: hoisted.idlePoll({
    repairMessage: null,
    isRepairReady: false,
    isRepairError: false,
  }),
}));
vi.mock('@/hooks/chat/use-decompose-poll', () => ({
  useDecomposePoll: hoisted.idlePoll({
    decompositionResult: null,
    isDecompositionReady: false,
    isDecompositionError: false,
  }),
}));
vi.mock('@/hooks/chat/use-best-of-n-poll', () => ({
  useBestOfNPoll: hoisted.idlePoll({
    bestOfNResult: null,
    isBestOfNReady: false,
    isBestOfNError: false,
  }),
}));
vi.mock('@/hooks/chat/use-verify-poll', () => ({
  useVerifyPoll: hoisted.idlePoll({
    verifyResult: null,
    isVerifyReady: false,
    isVerifyError: false,
  }),
}));
vi.mock('@/hooks/chat/use-pipeline-poll', () => ({
  usePipelinePoll: hoisted.idlePoll({
    pipelineResult: null,
    isPipelineReady: false,
    isPipelineError: false,
  }),
}));
vi.mock('@/hooks/chat/use-cost-ensemble-poll', () => ({
  useCostEnsemblePoll: hoisted.idlePoll({
    costEnsembleResult: null,
    isCostEnsembleReady: false,
    isCostEnsembleError: false,
  }),
}));
vi.mock('@/hooks/chat/use-role-pack-poll', () => ({
  useRolePackPoll: hoisted.idlePoll({
    rolePackResult: null,
    isRolePackReady: false,
    isRolePackError: false,
  }),
}));
vi.mock('@/hooks/chat/use-parallel-poll', () => ({
  useParallelPoll: (threadId: unknown) => {
    hoisted.polled.push(threadId);
    return {
      pollingMessages: [],
      isPolling: false,
      allResponded: false,
      isParallelError: false,
      handleViewInThread: () => undefined,
    };
  },
}));
vi.mock('@/hooks/chat/use-parallel-stream', () => ({ useParallelStream: () => ({ lanes: {} }) }));
vi.mock('@/hooks/chat/use-orchestration-stages', () => ({
  useOrchestrationStages: () => ({
    stages: [],
    hasProgress: false,
    errorMessage: null,
    reset: () => undefined,
  }),
}));
vi.mock('@/hooks/chat/use-role-pack-stages', () => ({
  useRolePackStages: () => ({ stages: [] }),
}));
vi.mock('@/hooks/chat/use-chat-stream', () => ({
  useChatStream: () => ({ progressStages: [], streamError: null }),
}));
vi.mock('@/hooks/chat/use-best-of-n-stream', () => ({
  useBestOfNStream: () => ({ stages: [], hasProgress: false, streamError: null }),
}));

vi.mock('@/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof UtilitiesModule>()),
  logger: { info: vi.fn(), error: vi.fn() },
}));
vi.mock('@/utilities/toast.utility', async (importOriginal) => {
  const actual = await importOriginal<typeof ToastModule>();
  return {
    ...actual,
    showToast: {
      ...actual.showToast,
      apiError: hoisted.toastApiError,
      error: vi.fn(),
      success: vi.fn(),
    },
  };
});

const MODEL = { provider: 'ANTHROPIC', model: 'claude-sonnet-4', displayName: 'Claude Sonnet 4' };
const THREAD = 't1';
const PRICE = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** The monthly jobs are used, so a Deep research job costs credit: the box asks every time. */
const PAID: DeepResearchEligibility = {
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 5,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: true,
  allowance: {
    size: 'STANDARD',
    limit: 5,
    used: 5,
    remaining: 0,
    priceMicroUsd: PRICE,
    creditAvailableMicroUsd: 4_000_000,
    exempt: false,
    blockedBy: null,
  },
};
/** A job the plan includes and a model that fits: nothing to ask. */
const INCLUDED: DeepResearchEligibility = {
  ...PAID,
  jobsUsedThisMonth: 1,
  allowance: { ...PAID.allowance!, used: 1, remaining: 4 },
};

type Payload = Record<string, unknown>;

/** One mounted surface, driven the same way whichever hook is under it. */
type Surface = {
  prepare: () => void;
  setDeep: () => void;
  send: () => void;
  gate: () => DeepResearchGateDialogProps;
  draft: () => string;
};
type Driver = {
  name: string;
  route: string;
  /** The accepted answer of a normal send on this route. */
  accepted: Record<string, unknown>;
  create: () => Surface;
  /** The research mode the request carries (one per step for Escalation). */
  modeOf: (payload: Payload) => unknown;
  inThread?: boolean;
};
type Ops<R> = {
  prepare: (r: R) => void;
  setDeep: (r: R) => void;
  send: (r: R) => void;
  gate: (r: R) => DeepResearchGateDialogProps;
  draft: (r: R) => string;
};

let client: QueryClient;
const wrapper = ({ children }: PropsWithChildren): ReactElement => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const DEEP = { mode: ResearchMode.DEEP };
const labAccepted = { messageId: 'm1', threadId: THREAD, prompt: '' };
const parallelAccepted = {
  messageId: 'm1',
  threadId: THREAD,
  prompt: '',
  responses: [],
  totalLatencyMs: 0,
  completedCount: 0,
  failedCount: 0,
  judgeEnabled: false,
  judgeModel: null,
};
const topMode = (p: Payload): unknown => p['researchMode'];
const chainModes = (p: Payload): unknown =>
  (p['chain'] as Payload[]).map((step) => step['researchMode']);

function surfaceOf<R>(hook: () => R, ops: Ops<R>): Surface {
  const view = renderHook(hook, { wrapper });
  const current = (): R => view.result.current;
  return {
    prepare: () => act(() => ops.prepare(current())),
    setDeep: () => act(() => ops.setDeep(current())),
    send: () => act(() => ops.send(current())),
    gate: () => ops.gate(current()),
    draft: () => ops.draft(current()),
  };
}

type LabPage = {
  composer: {
    setResearch: (next: { mode: ResearchMode }) => void;
    deepResearchGate: DeepResearchGateDialogProps;
  };
};
function lab<R extends LabPage>(
  name: string,
  route: string,
  hook: () => R,
  prepare: (r: R) => void,
  draft: (r: R) => string,
  send: (r: R) => void,
  modeOf: (payload: Payload) => unknown = topMode,
): Driver {
  return {
    name,
    route,
    accepted: labAccepted,
    modeOf,
    create: () =>
      surfaceOf(hook, {
        prepare,
        setDeep: (r) => r.composer.setResearch(DEEP),
        send,
        gate: (r) => r.composer.deepResearchGate,
        draft,
      }),
  };
}

const drivers: Driver[] = [
  lab(
    'Consensus',
    'consensus',
    useConsensusPage,
    (r) => {
      r.setPrompt('compare the sources');
      r.setSelectedModel(MODEL);
      r.handleToggleModel('OPENAI', 'gpt-4o', true);
    },
    (r) => r.prompt,
    (r) => r.handleSend(),
  ),
  lab(
    'Escalation',
    'escalation',
    useEscalationPage,
    (r) => {
      r.setPrompt('compare the sources');
      r.setSelectedModel(MODEL);
      r.handleAddModel('OPENAI', 'gpt-4o');
    },
    (r) => r.prompt,
    (r) => r.handleSend(),
    chainModes,
  ),
  lab(
    'Repair',
    'repair',
    useRepairPage,
    (r) => {
      r.setContent('fix this answer');
      r.handleToggleRepairType(RepairType.FORMAT);
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  lab(
    'Decompose',
    'decompose',
    useDecomposePage,
    (r) => {
      r.setContent('split this task');
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  lab(
    'Best-of-N',
    'best-of-n',
    useBestOfNPage,
    (r) => {
      r.setContent('write it three times');
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  lab(
    'Verify',
    'verify',
    useVerifyPage,
    (r) => {
      r.setContent('check this claim');
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  lab(
    'Pipeline',
    'pipeline',
    usePipelinePage,
    (r) => {
      r.setContent('run the stages please');
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  lab(
    'Cost-Ensemble',
    'cost-ensemble',
    useCostEnsemblePage,
    (r) => {
      r.setContent('answer cheaply');
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  lab(
    'Role Pack',
    'role-pack',
    useRolePackPage,
    (r) => {
      r.setContent('review this plan');
      r.setSelectedModel(MODEL);
    },
    (r) => r.content,
    (r) => r.handleSend(),
  ),
  {
    name: 'Compare',
    route: 'parallel',
    accepted: parallelAccepted,
    modeOf: topMode,
    create: () =>
      surfaceOf(useParallelComparePage, {
        prepare: (r) => {
          r.setPrompt('compare the sources');
          r.handleToggleModel(MODEL.provider, MODEL.model, true);
          r.handleToggleModel('OPENAI', 'gpt-4o', true);
        },
        setDeep: (r) => r.setResearch(DEEP),
        send: (r) => r.handleSend(),
        gate: (r) => r.deepResearchGate,
        draft: (r) => r.prompt,
      }),
  },
  {
    name: 'In-thread Compare',
    route: 'parallel',
    accepted: parallelAccepted,
    modeOf: topMode,
    inThread: true,
    create: () =>
      surfaceOf(() => useInThreadCompare({ threadId: THREAD }), {
        prepare: (r) => {
          r.setPrompt('compare the sources');
          r.handleToggleModel(MODEL.provider, MODEL.model, true);
          r.handleToggleModel('OPENAI', 'gpt-4o', true);
        },
        setDeep: (r) => r.setResearch(DEEP),
        send: (r) => r.handleSend(),
        gate: (r) => r.deepResearchGate,
        draft: (r) => r.prompt,
      }),
  },
];

function deepSurface(driver: Driver, eligibility: DeepResearchEligibility): Surface {
  client.setQueryData(queryKeys.deepResearch.eligibility(), eligibility);
  const surface = driver.create();
  surface.prepare();
  surface.setDeep();
  return surface;
}

describe.each(drivers)('Deep research on $name', (driver: Driver) => {
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    sendMock.mockReset();
    sendMock.mockResolvedValue({ ...driver.accepted, deepResearch: true });
    pushMock.mockReset();
    toastApiError.mockReset();
    polled.length = 0;
    preflightMock.mockReset();
    surfacePreflightMock.mockReset();
    surfacePreflightMock.mockResolvedValue({
      models: [
        {
          provider: MODEL.provider,
          model: MODEL.model,
          runs: 1,
          warnings: [],
          estimatedTokens: 30_000,
        },
      ],
      estimatedTokens: 30_000,
      remainingTokens: null,
      fits: true,
    });
    signInTestUser();
  });

  afterEach(() => {
    signOutTestUser();
  });

  it('asks the guard first and sends nothing before the paid confirmation', async () => {
    const surface = deepSurface(driver, PAID);

    surface.send();

    await waitFor(() => {
      expect(surface.gate().open).toBe(true);
    });
    expect(surface.gate().gate?.kind).toBe(DeepResearchGateKind.PAID);
    // Every model the surface will run is asked about, in one call.
    expect(surfacePreflightMock).toHaveBeenCalledTimes(1);
    expect(surfacePreflightMock).toHaveBeenCalledWith(
      expect.arrayContaining([{ provider: MODEL.provider, model: MODEL.model }]),
    );
    expect(sendMock).not.toHaveBeenCalled();
    expect(surface.draft()).not.toBe('');
  });

  it('sends the mode, one request id and the price the user saw, once, even on a double press', async () => {
    const surface = deepSurface(driver, PAID);

    surface.send();
    surface.send();
    await waitFor(() => {
      expect(surface.gate().open).toBe(true);
    });
    act(() => {
      surface.gate().onConfirm();
    });

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });
    const [route, body] = sendMock.mock.calls[0] as [string, Payload];
    expect(route).toBe(driver.route);
    const mode = driver.modeOf(body);
    expect(Array.isArray(mode) ? new Set(mode) : new Set([mode])).toEqual(
      new Set([ResearchMode.DEEP]),
    );
    expect(body['confirmedPaid']).toBe(true);
    expect(body['confirmedPriceMicroUsd']).toBe(PRICE);
    expect(body['clientRequestId']).toMatch(UUID);
  });

  it('sends at once when nothing needs asking, still with a request id and no paid flag', async () => {
    const surface = deepSurface(driver, INCLUDED);

    surface.send();

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });
    const body = (sendMock.mock.calls[0] as [string, Payload])[1];
    expect(body['clientRequestId']).toMatch(UUID);
    expect(body['confirmedPaid']).toBeUndefined();
    expect(body['confirmedPriceMicroUsd']).toBeUndefined();
    expect(surface.gate().open).toBe(false);
  });

  it(
    driver.inThread === true
      ? 'on deepResearch: true refreshes this thread, empties the composer and opens no page'
      : 'on deepResearch: true opens the thread page and starts no polling of its own',
    async () => {
      const surface = deepSurface(driver, INCLUDED);
      const invalidate = vi.spyOn(client, 'invalidateQueries');

      surface.send();

      if (driver.inThread === true) {
        await waitFor(() => {
          expect(invalidate).toHaveBeenCalledWith({
            queryKey: queryKeys.threads.messagesInfinite(THREAD),
          });
        });
        await waitFor(() => {
          expect(surface.draft()).toBe('');
        });
        expect(pushMock).not.toHaveBeenCalled();
        return;
      }
      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith(ROUTES.CHAT_THREAD(THREAD));
      });
      expect(pushMock).toHaveBeenCalledTimes(1);
      // The lab's poll never saw the thread, so its three minute backstop never starts.
      expect(polled).not.toContain(THREAD);
    },
  );

  it('keeps what the user typed and reads a refusal in the words chat uses', async () => {
    sendMock.mockRejectedValue(
      Object.assign(new Error('refused'), { code: DeepResearchApiCode.NO_CREDIT_OR_LIMIT }),
    );
    const surface = deepSurface(driver, INCLUDED);
    const typed = surface.draft();

    surface.send();

    await waitFor(() => {
      expect(toastApiError).toHaveBeenCalledTimes(1);
    });
    const options = toastApiError.mock.calls[0]?.[2] as { translate?: unknown } | undefined;
    expect(typeof options?.translate).toBe('function');
    expect(surface.draft()).toBe(typed);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('leaves an ordinary send alone: no guard, no request id, no thread page', async () => {
    sendMock.mockResolvedValue(driver.accepted);
    client.setQueryData(queryKeys.deepResearch.eligibility(), INCLUDED);
    const surface = driver.create();
    surface.prepare();

    surface.send();

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledTimes(1);
    });
    const body = (sendMock.mock.calls[0] as [string, Payload])[1];
    expect(body['clientRequestId']).toBeUndefined();
    expect(surfacePreflightMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
