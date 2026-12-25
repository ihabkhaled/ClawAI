import { type Mock, vi } from 'vitest';
import type { PaygReserveInput } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// The provider's own search on a normal chat answer: which calls may carry it, what is held before the call,
// what is settled from the number the vendor returns, and what happens when the vendor refuses the tool.
// Tests are written for Linux; they were not run on the Windows machine this was written on.

const price = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../clients/vendor-tool-rates.client', () => ({
  VendorToolRatesClient: vi.fn(function () {
    return price;
  }),
}));
vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../clients/provider-credit-headroom.client', () => ({
  ProviderCreditHeadroomClient: vi.fn(function () {
    return { affordableOutputTokens: vi.fn().mockResolvedValue(undefined) };
  }),
}));
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
}));
const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const PRICED_ROW = {
  rates: { searchCallMicroUsd: 5_000, codeRunMicroUsd: null },
  inputPerMillionMicroUsd: 3_000_000,
};

const userTurn = (metadata: Record<string, unknown> | null): unknown => ({
  id: 'um-1',
  threadId: 'th-1',
  role: 'USER',
  content: 'latest news?',
  metadata,
});

const context = (overrides: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [userTurn({ researchMode: 'AUTO' })],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    platformSurface: ChatSurface.CHAT,
    ...overrides,
  }) as unknown as AssembledContext;

const OFFER: ExecutionOptions = {
  fastPathEnabled: false,
  applyShortResponseConstraint: false,
  vendorToolsOffer: true,
};

const searchedReply = {
  id: 'r1',
  status: 'completed',
  output: [
    { type: 'web_search_call', id: 'ws1', status: 'completed' },
    {
      type: 'message',
      content: [
        {
          type: 'output_text',
          text: 'Here is the news.',
          annotations: [{ type: 'url_citation', url: 'https://news.example/a', title: 'News' }],
        },
      ],
    },
  ],
  usage: { input_tokens: 100, output_tokens: 20 },
};

const plainReply = {
  choices: [{ message: { content: 'plain answer' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 9, completion_tokens: 3 },
};

function build(access: ReturnType<typeof createFakePaygAccessControl>): ChatExecutionManager {
  const streamService = new Proxy(
    {},
    { get: (_t, p) => (p === 'startResponseProgressHeartbeat' ? () => () => {} : vi.fn()) },
  ) as unknown as ChatStreamService;
  return new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {} as unknown as QualityCheckManager,
    { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
    streamService,
    {} as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    undefined,
    new ProviderStreamExecutor(streamService),
    {
      register: () => new AbortController(),
      release: vi.fn(),
      getController: vi.fn(),
    } as unknown as StreamCancellationService,
    undefined,
    undefined,
    undefined,
    {
      find: vi.fn().mockResolvedValue(undefined),
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as ModelOutputLimitClient,
  );
}

function withEntitlements(
  access: ReturnType<typeof createFakePaygAccessControl>,
  slug = 'pro',
): void {
  (access as unknown as { entitlementsFor: Mock }).entitlementsFor = vi.fn(async () => ({
    isAdmin: false,
    plan: { slug, isTrialExpired: false },
    paygWallet: null,
  }));
}

function bodiesSent(): Array<Record<string, unknown>> {
  return httpRequest.mock.calls
    .map((call) => call[0] as { url: string; body?: Record<string, unknown> })
    .filter(
      (request) => request.url.includes('/responses') || request.url.includes('/chat/completions'),
    )
    .map((request) => request.body ?? {});
}

describe('vendor tools at the chokepoint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ProviderCircuitBreakerManager.resetAll();
    SamplingParameterSupportManager.forgetAll();
    price.read.mockResolvedValue(PRICED_ROW);
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
      CHAT_NATIVE_TOOL_CALLING_ENABLED: false,
    });
    httpRequest.mockImplementation(async (options: { url: string }) => {
      if (options.url.includes('/internal/connectors/config')) {
        return { ok: true, status: 200, data: { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' } };
      }
      // A turn that carries a vendor tool goes to /responses; every other turn stays on chat completions.
      return {
        ok: true,
        status: 200,
        data: options.url.includes('/responses') ? searchedReply : plainReply,
      };
    });
  });

  const run = (
    manager: ChatExecutionManager,
    options: ExecutionOptions | undefined,
    paygSurface?: PaygSurface,
    ctx: AssembledContext = context(),
  ) =>
    manager.callProvider(
      'GROK',
      'grok-4',
      ctx,
      Date.now(),
      false,
      undefined,
      undefined,
      options,
      undefined,
      paygSurface === undefined ? undefined : { surface: paygSurface },
    );

  it('sends the search, holds its price and results, and settles the count the vendor returned', async () => {
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    const response = await run(build(access), OFFER);

    const [sent] = bodiesSent();
    expect(JSON.stringify(sent?.['tools'])).toContain('web_search');
    // The row has no code-run rate, so no code tool goes out.
    expect(JSON.stringify(sent?.['tools'])).not.toContain('code_interpreter');
    // 3 searches x 5_000 micro-USD held as money; their 3 x 6000 result tokens are prompt.
    const reserved = access.reserveCredit.mock.calls[0]?.[0] as PaygReserveInput;
    expect(reserved.toolCostMicroUsd).toBe(15_000);
    expect(reserved.promptTokens).toBeGreaterThanOrEqual(18_000);
    expect(reserved.promptTokens).toBeLessThan(23_000);
    // The settlement prices the fee through the counts alone: one fee never goes both ways.
    expect(access.finalizeCredit.mock.calls[0]?.[2]).not.toHaveProperty('toolCostMicroUsd');
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit.mock.calls[0]?.[2]).toMatchObject({ searchCalls: 1 });
    expect(response.vendorToolUsage?.sources).toEqual([
      { url: 'https://news.example/a', title: 'News' },
    ]);
  });

  // `heldVendorToolCost` has one caller, the hold in chat-execution.manager.ts. Lose that line and a vendor's fee
  // is charged neither as tokens nor as money.
  it('never takes a hold that leaves the vendor fee out of the money', async () => {
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), OFFER);

    expect(access.reserveCredit.mock.calls[0]?.[0]).toMatchObject({ toolCostMicroUsd: 15_000 });
  });

  it('sends code with its own rate and settles it as code runs, apart from tool calls', async () => {
    price.read.mockResolvedValue({
      rates: { searchCallMicroUsd: 5_000, codeRunMicroUsd: 5_000 },
      inputPerMillionMicroUsd: 3_000_000,
    });
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config')
        ? { ok: true, status: 200, data: { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' } }
        : {
            ok: true,
            status: 200,
            data: {
              ...searchedReply,
              output: [
                { type: 'code_interpreter_call', id: 'c1', status: 'completed' },
                ...searchedReply.output,
              ],
            },
          },
    );
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), OFFER);

    expect(JSON.stringify(bodiesSent()[0]?.['tools'])).toContain('code_interpreter');
    // Both fees as money (3 searches and 2 code runs x 5_000), and 2 x 6000 result tokens more than search alone.
    const reserved = access.reserveCredit.mock.calls[0]?.[0] as PaygReserveInput;
    expect(reserved.toolCostMicroUsd).toBe(25_000);
    expect(reserved.promptTokens).toBeGreaterThanOrEqual(30_000);
    const settled = access.finalizeCredit.mock.calls[0]?.[2] as Record<string, number>;
    expect(settled).toMatchObject({ searchCalls: 1, codeRuns: 1, toolCalls: 0 });
  });

  it('sends code with a known zero rate, and settles no code runs', async () => {
    price.read.mockResolvedValue({
      rates: { searchCallMicroUsd: 5_000, codeRunMicroUsd: 0 },
      inputPerMillionMicroUsd: 3_000_000,
    });
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), OFFER);

    expect(JSON.stringify(bodiesSent()[0]?.['tools'])).toContain('code_interpreter');
    expect(access.finalizeCredit.mock.calls[0]?.[2]).not.toHaveProperty('codeRuns');
  });

  it('adds no tool to a call that is not offered one', async () => {
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), { ...OFFER, vendorToolsOffer: false });

    expect(JSON.stringify(bodiesSent()[0])).not.toContain('web_search');
    expect(price.read).not.toHaveBeenCalled();
  });

  // The coding agent is refused by the policy itself (vendor-tool-policy spec); its call needs another admission path.
  it.each([PaygSurface.JUDGE, PaygSurface.ORCHESTRATION])(
    'adds no tool to a call billed under %s',
    async (surface) => {
      const access = createFakePaygAccessControl();
      withEntitlements(access);

      await run(build(access), OFFER, surface);

      expect(JSON.stringify(bodiesSent()[0])).not.toContain('web_search');
    },
  );

  it('adds no tool for the Free plan, and none when our own research already ran', async () => {
    const free = createFakePaygAccessControl();
    withEntitlements(free, 'free');
    await run(build(free), OFFER);
    expect(JSON.stringify(bodiesSent()[0])).not.toContain('web_search');

    vi.clearAllMocks();
    const researched = createFakePaygAccessControl();
    withEntitlements(researched);
    await run(build(researched), OFFER, undefined, context({ researchRequested: true }));
    expect(JSON.stringify(bodiesSent().at(-1))).not.toContain('web_search');
  });

  it.each([null, { researchMode: 'NONE' }])(
    'sends no vendor search when the user switched web research off (%j)',
    async (metadata) => {
      const access = createFakePaygAccessControl();
      withEntitlements(access);
      const off = context({ threadMessages: [userTurn(metadata)] as never });

      await run(build(access), OFFER, undefined, off);

      expect(JSON.stringify(bodiesSent()[0]?.['tools'] ?? [])).not.toContain('web_search');
    },
  );

  it.each([
    { ownSearchRan: true },
    {
      threadMessages: [userTurn({ researchMode: 'AUTO', research: { runId: 'run-1' } })] as never,
    },
  ])('sends no vendor search after our own search ran (%j)', async (overrides) => {
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), OFFER, undefined, context(overrides));

    expect(JSON.stringify(bodiesSent()[0]?.['tools'] ?? [])).not.toContain('web_search');
  });

  it('sends no vendor search for a turn whose connected app the user declined', async () => {
    const access = createFakePaygAccessControl();
    withEntitlements(access);
    const declined = context({ platformNotices: [{}] as never });

    await run(build(access), OFFER, undefined, declined);

    expect(JSON.stringify(bodiesSent()[0]?.['tools'] ?? [])).not.toContain('web_search');
  });

  it('sends no tool for a model with no search price', async () => {
    price.read.mockResolvedValue({
      rates: { searchCallMicroUsd: null, codeRunMicroUsd: null },
      inputPerMillionMicroUsd: 3_000_000,
    });
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), OFFER);

    expect(JSON.stringify(bodiesSent()[0])).not.toContain('web_search');
  });

  it('settles no search when the vendor reported none', async () => {
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config')
        ? { ok: true, status: 200, data: { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' } }
        : {
            ok: true,
            status: 200,
            data: { ...searchedReply, output: [searchedReply.output[1]] },
          },
    );
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    await run(build(access), OFFER);

    expect(access.finalizeCredit.mock.calls[0]?.[2]).not.toHaveProperty('searchCalls');
  });

  it('answers once without the tool when the vendor refuses it, under a new hold', async () => {
    let providerCalls = 0;
    httpRequest.mockImplementation(async (options: { url: string }) => {
      if (options.url.includes('/internal/connectors/config')) {
        return { ok: true, status: 200, data: { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' } };
      }
      providerCalls += 1;
      return providerCalls === 1
        ? {
            ok: false,
            status: 400,
            data: { error: { message: 'The web_search tool is not supported for this model' } },
          }
        : {
            ok: true,
            status: 200,
            data: {
              choices: [{ message: { content: 'plain answer' }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 9, completion_tokens: 3 },
            },
          };
    });
    const access = createFakePaygAccessControl();
    withEntitlements(access);

    const response = await run(build(access), OFFER);

    expect(response.content).toBe('plain answer');
    expect(providerCalls).toBe(2);
    expect(JSON.stringify(bodiesSent()[1])).not.toContain('web_search');
    expect(access.reserveCredit).toHaveBeenCalledTimes(2);
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
  });

  it('sizes a Compare lane hold for the tool and lets only that lane call carry it', async () => {
    const access = createFakePaygAccessControl();
    withEntitlements(access);
    const manager = build(access);

    const hold = await manager.reserveCompareLane({
      provider: 'GROK',
      model: 'grok-4',
      context: context({ platformSurface: ChatSurface.COMPARE }),
      requestId: 'group-1:lane:0',
    });
    const reserved = access.reserveCredit.mock.calls[0]?.[0] as PaygReserveInput;
    expect(reserved.toolCostMicroUsd).toBe(15_000);
    expect(reserved.promptTokens).toBeGreaterThanOrEqual(18_000);

    await manager.callProvider(
      'GROK',
      'grok-4',
      context({ platformSurface: ChatSurface.COMPARE }),
      Date.now(),
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      { surface: PaygSurface.COMPARE, workflow: 'compare-lane', hold },
    );

    expect(JSON.stringify(bodiesSent()[0])).toContain('web_search');
    expect(access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit.mock.calls[0]?.[2]).toMatchObject({ searchCalls: 1 });
  });
});

// With charging off the hold is unmetered and the settlement sends nothing, so the vendor's fee is reported as a
// cost the platform paid. With charging on auth-service counts it from the settlement, so nothing is reported.
describe('a vendor tool fee and the monthly money limit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    price.read.mockResolvedValue(PRICED_ROW);
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CHAT_NATIVE_TOOL_CALLING_ENABLED: false,
    });
    httpRequest.mockImplementation(async (options: { url: string }) => ({
      ok: true,
      status: 200,
      data: options.url.includes('/internal/connectors/config')
        ? { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' }
        : searchedReply,
    }));
  });

  // `reason` null is a metered hold; otherwise the hold auth-service gives no money for, with its reason.
  async function answer(reason: string | null): Promise<Mock> {
    const access = createFakePaygAccessControl();
    if (reason !== null) {
      Object.assign(access.hold, {
        metered: false,
        reservationId: null,
        reason,
      });
    }
    const record = vi.fn(async () => {});
    Object.assign(access, { recordVendorToolFee: record });
    withEntitlements(access);
    await build(access).callProvider(
      'GROK',
      'grok-4',
      context(),
      Date.now(),
      false,
      undefined,
      undefined,
      OFFER,
    );
    return record;
  }

  it.each([
    ['charging is off', 'METERING_DISABLED'],
    ['charging is on but the connector is not billed in credit, pilot users too', 'NOT_PAYG'],
  ])('records the fee of the calls the vendor reported, once, when %s', async (_state, reason) => {
    const record = await answer(reason);

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', provider: 'GROK', costMicroUsd: 5_000 }),
    );
  });

  it.each([
    ['the settlement counts it (charging on, or a pilot user, billed connector)', null],
    ['an administrator, who has no limit', 'ADMIN_BYPASS'],
  ])('records nothing of its own when %s', async (_state, reason) => {
    expect(await answer(reason)).not.toHaveBeenCalled();
  });
});
