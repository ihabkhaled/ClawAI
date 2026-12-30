import { DeepResearchReportCallOutcome } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import {
  STREAM_RUN_LOCK_LOST_MESSAGE,
  STREAM_RUN_REPLACED_MESSAGE,
} from '../constants/stream-cancellation.constants';
import { DeepResearchModelRunnerManager } from '../managers/deep-research-model-runner.manager';
import { DeepResearchReportFundingManager } from '../managers/deep-research-report-funding.manager';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ModeExecutionGatewayManager } from '../managers/mode-execution-gateway.manager';
import type { DeepResearchJobFunding } from '../types/deep-research-report-funding.types';
import { issueJobFunding } from '../utilities/deep-research-job-funding.utility';
import { fakeBookingRedis, FakeDeepReportLedger } from './helpers/fake-deep-report-ledger.helper';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// DR-207: the real token chokepoint, runner and funding manager; only the provider and research-service are doubles.
vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Service test-token'),
}));
const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const job = { jobId: 'job-1', userId: 'u1', timeoutMs: 1000, keepMs: 60_000 };
const input = {
  provider: 'OPENAI',
  model: 'gpt-5',
  system: 'sys',
  prompt: 'x'.repeat(3000),
  maxOutputTokens: 2000,
};
const reply = (content = 'a section [1]') => ({
  ok: true,
  status: 200,
  data: {
    choices: [{ message: { content }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: 100,
      completion_tokens: 40,
      prompt_tokens_details: { cached_tokens: 60 },
    },
  },
});
const context = () => ({
  userId: 'u1',
  systemPrompt: null,
  threadMessages: [],
  memories: [],
  contextPackItems: [],
  fileContents: [],
  workspaceCitations: [],
  tokenBudget: 4096,
});

function build(reserve: number | null = 100_000) {
  const access = { ...createFakePaygAccessControl(), hasTokenQuotaRoom: vi.fn(async () => true) };
  const chat = new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as never,
    {} as never,
    { setExecutionManager: vi.fn() } as never,
    {} as never,
    {} as never,
    access as never,
    {} as never,
    {} as never,
  );
  const ledger = new FakeDeepReportLedger(reserve, {
    'gpt-5': { input: 1_000_000, output: 5_000_000 },
  });
  const { redis, store } = fakeBookingRedis();
  const funding = new DeepResearchReportFundingManager(ledger as never, redis as never);
  const runner = new DeepResearchModelRunnerManager(
    { build: vi.fn(async () => ({ context: context() })) } as never,
    new ModeExecutionGatewayManager(chat),
    access as never,
    funding,
  );
  return { access, chat, ledger, store, runner };
}

/** Everything of the person's money and allowance the chokepoint can touch. */
const billed = (access: ReturnType<typeof build>['access']): string[] =>
  Object.entries({
    hasTokenQuotaRoom: access.hasTokenQuotaRoom,
    reserveCredit: access.reserveCredit,
    finalizeCredit: access.finalizeCredit,
    recordUsage: access.recordUsage,
    recordUnbilledThinking: access.recordUnbilledThinking,
    resolveOutputCeiling: access.resolveOutputCeiling,
    admitLabCall: access.admitLabCall,
  })
    .filter(([, spy]) => (spy as Mock).mock.calls.length > 0)
    .map(([name]) => name);

const providerCalls = () =>
  httpRequest.mock.calls.filter(([args]) => !String(args.url).includes('/internal/'));

let provider: () => unknown;
beforeEach(() => {
  vi.clearAllMocks();
  appConfigGet.mockReturnValue({
    OLLAMA_SERVICE_URL: 'http://ollama:4008',
    OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
    CONNECTOR_SERVICE_URL: 'http://connector:4011',
    AUTH_SERVICE_URL: 'http://auth:4001',
  });
  provider = () => reply();
  httpRequest.mockImplementation(async ({ url }: { url: string }) =>
    url.includes('/internal/connectors/config')
      ? { ok: true, status: 200, data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k' } }
      : provider(),
  );
});

describe('a report the job pays for', () => {
  it('touches nothing of the person and books the real tokens on the job', async () => {
    const { access, ledger, runner, store } = build();
    const call = runner.forRun('u1', new AbortController().signal, job);
    await expect(call(input)).resolves.toMatchObject({ content: 'a section [1]' });

    expect(billed(access)).toEqual([]);
    expect(ledger.closed).toEqual([
      {
        userId: 'u1',
        grantId: 'grant-1',
        outcome: DeepResearchReportCallOutcome.ANSWERED,
        // The cached part is inside the provider's prompt count: priced once.
        usage: {
          inputTokens: 40,
          cachedInputTokens: 60,
          cacheWriteInputTokens: 0,
          outputTokens: 40,
        },
      },
    ]);
    expect(ledger.booked).toBe(300);
    expect(store.size).toBe(0);
  });

  it('still bills the person, and asks for no grant, when the job does not pay', async () => {
    const { access, ledger, runner } = build();
    await runner.forRun('u1', new AbortController().signal)(input);
    expect(billed(access)).toEqual(
      expect.arrayContaining([
        'hasTokenQuotaRoom',
        'reserveCredit',
        'finalizeCredit',
        'recordUsage',
      ]),
    );
    expect(ledger.opened).toEqual([]);
  });

  it('asks the provider for no more than the grant', async () => {
    const { ledger, runner } = build(5000);
    await runner.forRun('u1', new AbortController().signal, job)(input);
    const granted = 5000 - (ledger.opened[0]?.promptTokens ?? 0);
    const body = JSON.stringify(providerCalls()[0]?.[0].body);
    expect(granted).toBeLessThan(2000 * 5);
    expect(body).toContain(`:${String(Math.floor(granted / 5))}`);
  });

  it('calls no model when the money is gone, and never turns to the person', async () => {
    const { access, runner } = build(100);
    await expect(
      runner.forRun('u1', new AbortController().signal, job)(input),
    ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_JOB_MONEY_SPENT' });
    expect(providerCalls()).toHaveLength(0);
    expect(billed(access)).toEqual([]);
  });

  it.each([429, 402, 503])(
    'gives the money back when the provider refuses (%d)',
    async (status) => {
      provider = () => ({ ok: false, status, data: { error: { message: 'no' } } });
      const { access, ledger, runner } = build();
      const error = await runner
        .forRun(
          'u1',
          new AbortController().signal,
          job,
        )(input)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(ledger.states()).toEqual(['RELEASED']);
      expect(ledger.reserve).toBe(100_000);
      expect(billed(access)).toEqual([]);
    },
  );

  it('keeps the money held when the call left and its end is unknown', async () => {
    provider = () => {
      throw new Error('socket hang up');
    };
    const { access, ledger, runner } = build();
    await expect(runner.forRun('u1', new AbortController().signal, job)(input)).rejects.toThrow();
    expect(ledger.states()).toEqual(['UNKNOWN']);
    expect(billed(access)).toEqual([]);
  });

  it('books an answer nobody can use as unusable, not as a section', async () => {
    provider = () => reply('');
    const { ledger, runner } = build();
    await expect(runner.forRun('u1', new AbortController().signal, job)(input)).rejects.toThrow();
    expect(ledger.states()).toEqual(['UNKNOWN']);
  });

  it.each([
    ['the owner pressed Stop: the tokens used are paid', undefined, 'STOPPED_BY_OWNER', 'SETTLED'],
    [
      'another replica took the job over',
      new DOMException(STREAM_RUN_LOCK_LOST_MESSAGE, 'AbortError'),
      'UNUSABLE',
      'UNKNOWN',
    ],
    [
      'a newer run replaced this one',
      new DOMException(STREAM_RUN_REPLACED_MESSAGE, 'AbortError'),
      'UNUSABLE',
      'UNKNOWN',
    ],
  ])('books a call cut off because %s', async (_name, reason, outcome, state) => {
    const controller = new AbortController();
    provider = () => {
      controller.abort(reason);
      return reply();
    };
    const { access, ledger, runner } = build();
    await expect(runner.forRun('u1', controller.signal, job)(input)).rejects.toMatchObject({
      stopped: true,
    });
    expect(ledger.closed).toMatchObject([{ outcome, usage: { outputTokens: 40 } }]);
    expect(ledger.states()).toEqual([state]);
    expect(billed(access)).toEqual([]);
  });

  it('charges nothing for a stopped call that reported no tokens', async () => {
    const controller = new AbortController();
    provider = () => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    };
    const { ledger, runner } = build();
    await expect(runner.forRun('u1', controller.signal, job)(input)).rejects.toThrow();
    expect(ledger.states()).toEqual(['UNKNOWN']);
    expect(ledger.booked).toBe(0);
  });

  it('asks for no grant once the writer was stopped', async () => {
    const { ledger, runner } = build();
    await expect(runner.forRun('u1', AbortSignal.abort(), job)(input)).rejects.toThrow();
    expect(ledger.opened).toEqual([]);
  });
});

describe('the funding the chokepoint accepts', () => {
  const grant = {
    grantId: 'g1',
    jobId: 'job-1',
    operationId: 'op',
    provider: 'OPENAI',
    model: 'gpt-5',
    maxOutputTokens: 500,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const issued = (now?: number): DeepResearchJobFunding =>
    issueJobFunding(
      { grant, jobId: 'job-1', operationId: 'op', provider: 'OPENAI', model: 'gpt-5' },
      'OPENAI',
      now,
    );
  const callWith = (
    chat: ChatExecutionManager,
    jobFunding: DeepResearchJobFunding,
    model = 'gpt-5',
  ) =>
    chat.callProvider(
      'OPENAI',
      model,
      context() as never,
      Date.now(),
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      { jobFunding },
    );

  it('carries exactly one call', async () => {
    const { chat, access } = build();
    const funding = issued();
    await expect(callWith(chat, funding)).resolves.toMatchObject({ content: 'a section [1]' });
    await expect(callWith(chat, funding)).rejects.toThrow('already used');
    expect(providerCalls()).toHaveLength(1);
    expect(billed(access)).toEqual([]);
  });

  it('refuses one that was made up, copied, or is for another model, before any call', async () => {
    const { chat, access } = build();
    const real = issued();
    const fromTheWire = JSON.parse(JSON.stringify(real)) as DeepResearchJobFunding;
    await expect(callWith(chat, fromTheWire)).rejects.toThrow('not issued');
    await expect(callWith(chat, { ...real })).rejects.toThrow('not issued');
    await expect(callWith(chat, real, 'gpt-5-pro')).rejects.toThrow('another model');
    expect(providerCalls()).toHaveLength(0);
    expect(billed(access)).toEqual([]);
  });

  it('refuses one that ran out between the grant and the call', async () => {
    const { chat } = build();
    const funding = issued();
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ['Date'] });
    try {
      await expect(callWith(chat, funding)).rejects.toThrow('ran out');
    } finally {
      vi.useRealTimers();
    }
    expect(providerCalls()).toHaveLength(0);
  });
});
