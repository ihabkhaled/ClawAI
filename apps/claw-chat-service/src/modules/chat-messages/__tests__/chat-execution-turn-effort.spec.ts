import { type Mock, vi } from 'vitest';
import { ClawEffortProfile, PaygSurface, TokenLedgerContext } from '@claw/shared-types';

// The picked effort at the chokepoint: from the turn scope to the provider body (rich answers stage 4).

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AccessControlService } from '../services/access-control.service';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { AssembledContext } from '../types/context.types';
import type { CreateMessageData } from '../types/chat-messages.types';
import { runWithTurnEffort, withTurnEffortMetadata } from '../utilities/turn-effort.utility';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

const { appConfigGet, effortValues, effortSwitch } = vi.hoisted(() => ({
  appConfigGet: vi.fn(),
  effortValues: vi.fn(),
  effortSwitch: { on: true, lowestByDefault: true },
}));

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../clients/model-capability.client', () => ({
  ModelCapabilityClient: vi.fn(function () {
    return { resolveEffortValues: effortValues };
  }),
}));
vi.mock('../../tunable-settings/utilities/chat-setting-reader.utility', () => ({
  readChatSetting: (_reader: unknown, definition: { key: string; default: unknown }): unknown =>
    new Map<string, unknown>([
      ['chat.effortEnabled', effortSwitch.on],
      ['chat.lowestEffortByDefault', effortSwitch.lowestByDefault],
    ]).get(definition.key) ?? definition.default,
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined),
}));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest, httpStream } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
  httpStream: Mock;
};

const context = {
  userId: 'user-1',
  systemPrompt: 'You are a test assistant.',
  messages: [{ role: 'user', content: 'hi' }],
  threadMessages: [],
  contextChunks: [],
  memoryEntries: [],
  attachments: [],
  fileContents: [],
} as unknown as AssembledContext;

const ok = {
  ok: true,
  status: 200,
  data: {
    id: 'chatcmpl-1',
    choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
  },
};

const connector = (provider: string) => ({
  ok: true,
  status: 200,
  data: { provider, apiKey: 'sk-test', baseUrl: 'https://provider.invalid/v1' },
});

describe('ChatExecutionManager picked effort', () => {
  let manager: ChatExecutionManager;

  beforeEach(() => {
    vi.clearAllMocks();
    httpRequest.mockReset();
    effortSwitch.on = true;
    effortSwitch.lowestByDefault = true;
    SamplingParameterSupportManager.forgetAll();
    effortValues.mockResolvedValue(['low', 'medium', 'high']);
    appConfigGet.mockReturnValue({
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      CHAT_NATIVE_TOOL_CALLING_ENABLED: false,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    });
    const stream = new Proxy({}, { get: () => vi.fn() }) as unknown as ChatStreamService;
    manager = new ChatExecutionManager(
      {
        buildPromptString: vi.fn().mockReturnValue('user prompt'),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
        buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      } as unknown as ContextAssemblyManager,
      {
        checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
      } as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      stream,
      {} as unknown as SearchFirstManager,
      createFakePaygAccessControl() as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      {} as unknown as LocalModelSelectionService,
      new ProviderStreamExecutor(stream),
      {
        register: () => new AbortController(),
        getController: vi.fn(),
        release: vi.fn(),
        carryStop: vi.fn(),
      } as unknown as StreamCancellationService,
    );
  });

  async function send(
    picked: ClawEffortProfile | undefined,
    provider = 'OPENAI',
    ledger?: TokenLedgerContext,
  ): Promise<Record<string, unknown>[]> {
    await runWithTurnEffort(picked, () =>
      manager.callProvider(
        provider,
        'model-1',
        context,
        Date.now(),
        false,
        undefined,
        undefined,
        undefined,
        ledger,
      ),
    );
    return httpRequest.mock.calls.slice(1).map((call) => call[0].body as Record<string, unknown>);
  }

  function replies(provider: string, ...calls: unknown[]): void {
    httpRequest.mockResolvedValueOnce(connector(provider));
    for (const call of calls) httpRequest.mockResolvedValueOnce(call);
  }

  it.each([
    [['low', 'medium', 'high'], 'low'],
    [['none', 'low', 'medium'], 'none'],
    [['minimal', 'low'], 'minimal'],
    [['medium', 'high'], 'medium'],
  ])('sends the lowest of %s when nothing was picked', async (values, sent) => {
    effortValues.mockResolvedValue(values);
    replies('OPENAI', ok);
    const [body] = await send(undefined);
    expect(body?.['reasoning_effort']).toBe(sent);
  });

  it('sends nothing to a model that lists no level', async () => {
    effortValues.mockResolvedValue([]);
    replies('OPENAI', ok);
    const [body] = await send(undefined);
    expect(body).not.toHaveProperty('reasoning_effort');
  });

  it('sends nothing when nothing was picked and the default is switched off', async () => {
    effortSwitch.lowestByDefault = false;
    replies('OPENAI', ok);
    const [body] = await send(undefined);
    expect(body).not.toHaveProperty('reasoning_effort');
    expect(effortValues).not.toHaveBeenCalled();
  });

  it('sends the default on a streamed answer too, as normal chat and Compare lanes do', async () => {
    replies('OPENAI');
    const chunk = { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] };
    httpStream.mockResolvedValue({
      ok: true,
      status: 200,
      errorBody: '',
      chunks: (async function* generate() {
        yield `data: ${JSON.stringify(chunk)}\n\n`;
        yield 'data: [DONE]\n\n';
      })(),
    });
    await manager.streamModelForLane('OPENAI', 'model-1', context, Date.now(), undefined, {
      threadId: 'th-1',
      laneId: 'lane-1',
      paygCall: { surface: PaygSurface.CHAT, workflow: 'chat' },
    } as never);
    expect(httpStream.mock.calls[0]?.[0].body).toHaveProperty('reasoning_effort', 'low');
  });

  it('looks nothing up for an Ollama lane, which does not think unless a level is sent', async () => {
    replies('OLLAMA', { ok: true, status: 200, data: { message: { content: 'ok' }, done: true } });
    const [body] = await send(undefined, 'OLLAMA');
    expect(body?.['think']).toBe(false);
    expect(effortValues).not.toHaveBeenCalled();
  });

  it('leaves no notice and no stored pick when the default was applied', async () => {
    effortValues.mockResolvedValue(['low']);
    replies('OPENAI', ok);
    await runWithTurnEffort(undefined, async () => {
      await manager.callProvider('OPENAI', 'model-1', context, Date.now(), false);
      const answer = { role: 'ASSISTANT', provider: 'OPENAI', model: 'model-1' };
      expect(withTurnEffortMetadata(answer as CreateMessageData)).toEqual(answer);
      const question = { role: 'USER' };
      expect(withTurnEffortMetadata(question as CreateMessageData)).toEqual(question);
    });
  });

  it('recovers from a refused default outside any request, then uses the next level up', async () => {
    effortValues.mockResolvedValue(['none', 'low']);
    replies('OPENROUTER', {
      ok: false,
      status: 400,
      data: { error: { message: 'Reasoning is mandatory for this model' } },
    });
    replies('OPENROUTER', ok);
    replies('OPENROUTER', ok);
    // No runWithTurnEffort: background work has no turn scope.
    const call = (): Promise<unknown> =>
      manager.callProvider('OPENROUTER', 'model-1', context, Date.now(), false);
    await call();
    await call();
    const bodies = httpRequest.mock.calls
      .map((entry) => entry[0].body as Record<string, unknown> | undefined)
      .filter((body) => body !== undefined);
    expect(bodies.map((body) => body?.['reasoning'])).toEqual([
      { effort: 'none' },
      undefined,
      { effort: 'low' },
    ]);
  });

  it.each([
    [ClawEffortProfile.LOW, 'low'],
    [ClawEffortProfile.HIGH, 'high'],
    [ClawEffortProfile.MAX, 'high'],
  ])('sends %s as %s', async (picked, sent) => {
    replies('OPENAI', ok);
    const [body] = await send(picked);
    expect(body?.['reasoning_effort']).toBe(sent);
  });

  it.each([
    [['none', 'low'], 'none'],
    [['minimal', 'low'], 'minimal'],
    [['low', 'high'], 'low'],
  ])('sends Instant on a model taking %s as %s', async (values, sent) => {
    effortValues.mockResolvedValue(values);
    replies('OPENAI', ok);
    const [body] = await send(ClawEffortProfile.MINIMAL);
    expect(body?.['reasoning_effort']).toBe(sent);
  });

  it('sends a Gemini level as reasoning_effort on the compatible route', async () => {
    replies('GEMINI', ok);
    const [body] = await send(ClawEffortProfile.MEDIUM, 'GEMINI');
    expect(body?.['reasoning_effort']).toBe('medium');
    expect(body).not.toHaveProperty('reasoning');
  });

  it('gives a judge the lowest level whatever was picked', async () => {
    replies('OPENAI', ok);
    const [body] = await send(ClawEffortProfile.MAX, 'OPENAI', TokenLedgerContext.JUDGE);
    expect(body?.['reasoning_effort']).toBe('low');
  });

  it.each(['vision-helper', 'cost-ensemble-classify'])(
    'gives the %s helper call the lowest level',
    async (workflow) => {
      replies('OPENAI', ok);
      await runWithTurnEffort(ClawEffortProfile.HIGH, () =>
        manager.callProvider(
          'OPENAI',
          'model-1',
          context,
          Date.now(),
          false,
          undefined,
          undefined,
          undefined,
          TokenLedgerContext.CHAT,
          { surface: PaygSurface.CHAT, workflow },
        ),
      );
      expect(httpRequest.mock.calls.at(-1)?.[0].body).toHaveProperty('reasoning_effort', 'low');
    },
  );

  it('ignores a pick while the choice is off and sends the default', async () => {
    effortSwitch.on = false;
    replies('OPENAI', ok);
    const [body] = await send(ClawEffortProfile.HIGH);
    expect(body?.['reasoning_effort']).toBe('low');
  });

  it('resends with the next lower level and notes it for the answer', async () => {
    replies('DEEPSEEK', {
      ok: false,
      status: 400,
      data: { error: { message: 'Unrecognized argument: reasoning_effort' } },
    });
    replies('DEEPSEEK', ok);
    let stored: unknown;
    await runWithTurnEffort(ClawEffortProfile.HIGH, async () => {
      await manager.callProvider('DEEPSEEK', 'model-1', context, Date.now(), false);
      stored = withTurnEffortMetadata({
        role: 'ASSISTANT',
        provider: 'DEEPSEEK',
        model: 'model-1',
      } as CreateMessageData).metadata;
    });
    const bodies = httpRequest.mock.calls
      .map((call) => call[0].body as Record<string, unknown> | undefined)
      .filter((body) => body !== undefined);
    expect(bodies.map((body) => body?.['reasoning_effort'])).toEqual(['high', 'medium']);
    expect(stored).toEqual({ effortNotice: { requested: 'HIGH', applied: 'MEDIUM' } });
  });

  const refusal = (message: string, status = 400): unknown => ({
    ok: false,
    status,
    data: { error: { message } },
  });
  const sentLevels = (): unknown[] =>
    httpRequest.mock.calls
      .map((call) => call[0].body as Record<string, unknown> | undefined)
      .filter((body) => body !== undefined)
      .map((body) => body?.['reasoning_effort']);

  it('tries one lower level, then no field, and stops there', async () => {
    replies('OPENAI', refusal('Unsupported reasoning_effort'));
    replies('OPENAI', refusal('Unsupported reasoning_effort'));
    replies('OPENAI', refusal('Unsupported reasoning_effort'));
    await expect(send(ClawEffortProfile.HIGH)).rejects.toThrow();
    expect(sentLevels()).toEqual(['high', 'medium', undefined]);
  });

  it('drops the field at once when no lower level is left', async () => {
    replies('OPENAI', refusal('Unsupported reasoning_effort'));
    replies('OPENAI', ok);
    await send(ClawEffortProfile.LOW);
    expect(sentLevels()).toEqual(['low', undefined]);
  });

  it.each([
    [ClawEffortProfile.LOW, 'medium'],
    [ClawEffortProfile.MINIMAL, 'medium'],
    [ClawEffortProfile.HIGH, 'high'],
  ])('never sends less than the model lowest when %s is picked', async (picked, sent) => {
    effortValues.mockResolvedValue(['medium', 'high', 'xhigh']);
    replies('OPENAI', ok);
    const [body] = await send(picked);
    expect(body?.['reasoning_effort']).toBe(sent);
  });

  it.each([
    [
      'a Gemini array body',
      400,
      [{ error: { code: 400, message: 'Thinking level is not supported for this model.' } }],
    ],
    [
      'a FastAPI 422',
      422,
      { detail: [{ loc: ['body', 'reasoning_effort'], msg: 'not permitted' }] },
    ],
    ['an enum refusal', 400, { error: { message: 'unknown variant `high`, expected `low`' } }],
  ])('retries %s that refuses the level', async (_name, status, data) => {
    replies('OPENAI', { ok: false, status, data });
    replies('OPENAI', ok);
    await send(ClawEffortProfile.HIGH);
    expect(sentLevels()).toEqual(['high', 'medium']);
  });

  it.each([
    ['another field', { error: { message: 'messages must not be empty' } }],
    ['another enum', [{ error: { message: 'unknown variant `auto`, expected `text`' } }]],
    ['a 422 about another field', { detail: [{ loc: ['body', 'messages'], msg: 'too long' }] }],
  ])('does not resend %s', async (_name, data) => {
    replies('OPENAI', { ok: false, status: 400, data });
    await expect(send(ClawEffortProfile.HIGH)).rejects.toThrow();
    expect(sentLevels()).toEqual(['high']);
  });

  it.each(['office-edit-plan', 'platform-summary'])(
    'gives the %s step the lowest level',
    async (workflow) => {
      replies('OPENAI', ok);
      await runWithTurnEffort(ClawEffortProfile.MAX, () =>
        manager.callProvider(
          'OPENAI',
          'model-1',
          context,
          Date.now(),
          false,
          undefined,
          undefined,
          undefined,
          TokenLedgerContext.FILE_GENERATION,
          { surface: PaygSurface.FILE_GENERATION, workflow },
        ),
      );
      expect(httpRequest.mock.calls.at(-1)?.[0].body).toHaveProperty('reasoning_effort', 'low');
    },
  );

  it.each([
    ['gemini-3.5-flash-lite', ['minimal', 'low', 'high'], undefined, { thinkingLevel: 'minimal' }],
    [
      'gemini-3.5-flash-lite',
      ['minimal', 'low', 'high'],
      ClawEffortProfile.HIGH,
      { thinkingLevel: 'high' },
    ],
    ['gemini-2.5-flash', ['none', 'low', 'high'], undefined, { thinkingBudget: 0 }],
    ['gemini-2.5-pro', ['low', 'medium'], undefined, { thinkingBudget: 1024 }],
    ['gemini-9-unknown', [], ClawEffortProfile.HIGH, undefined],
  ])('sets thinking on the native body of %s (%s, %s)', async (model, values, picked, sent) => {
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      ENABLE_GEMINI_FILES_API: true,
      CHAT_NATIVE_TOOL_CALLING_ENABLED: false,
    });
    effortValues.mockResolvedValue(values);
    replies('GEMINI', {
      ok: true,
      status: 200,
      data: {
        candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 },
      },
    });
    await runWithTurnEffort(picked, () =>
      manager.callProvider('GEMINI', model, context, Date.now(), false),
    );
    const body = httpRequest.mock.calls.at(-1)?.[0].body as {
      generationConfig?: { thinkingConfig?: unknown };
    };
    expect(body.generationConfig?.thinkingConfig).toEqual(sent);
  });

  it('does not resend a refusal about reasoning when no level was sent', async () => {
    effortValues.mockResolvedValue([]);
    replies('DEEPSEEK', {
      ok: false,
      status: 400,
      data: { error: { message: 'reasoning models need a longer prompt' } },
    });
    await expect(send(undefined, 'DEEPSEEK')).rejects.toThrow();
    expect(httpRequest).toHaveBeenCalledTimes(2);
  });
});
