import { type Mock, vi } from 'vitest';
import { ClawEffortProfile, PaygSurface, TokenLedgerContext } from '@claw/shared-types';

// The picked effort at the chokepoint: from the turn scope to the provider body (rich answers stage 4).

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { ChatStreamService } from '../services/chat-stream.service';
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
  effortSwitch: { on: true },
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
    definition.key === 'chat.effortEnabled' ? effortSwitch.on : definition.default,
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined),
}));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };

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
    effortValues.mockResolvedValue(['low', 'medium', 'high']);
    appConfigGet.mockReturnValue({
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      CHAT_NATIVE_TOOL_CALLING_ENABLED: false,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    });
    manager = new ChatExecutionManager(
      {
        buildPromptString: vi.fn().mockReturnValue('user prompt'),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      } as unknown as ContextAssemblyManager,
      {
        checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
      } as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      {} as unknown as ChatStreamService,
      {} as unknown as SearchFirstManager,
      createFakePaygAccessControl() as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      {} as unknown as LocalModelSelectionService,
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

  it('sends nothing about effort when nothing was picked', async () => {
    replies('OPENAI', ok);
    const [body] = await send(undefined);
    expect(body).not.toHaveProperty('reasoning_effort');
    expect(effortValues).not.toHaveBeenCalled();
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

  it('leaves a judge at the default level', async () => {
    replies('OPENAI', ok);
    const [body] = await send(ClawEffortProfile.MAX, 'OPENAI', TokenLedgerContext.JUDGE);
    expect(body).not.toHaveProperty('reasoning_effort');
  });

  it.each(['vision-helper', 'cost-ensemble-classify'])(
    'leaves the %s helper call at the default level',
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
      expect(httpRequest.mock.calls.at(-1)?.[0].body).not.toHaveProperty('reasoning_effort');
    },
  );

  it('ignores a pick while the switch is off', async () => {
    effortSwitch.on = false;
    replies('OPENAI', ok);
    const [body] = await send(ClawEffortProfile.HIGH);
    expect(body).not.toHaveProperty('reasoning_effort');
  });

  it('resends once without a refused level and notes it for the answer', async () => {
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
    expect(bodies.map((body) => body?.['reasoning_effort'])).toEqual(['high', undefined]);
    expect(stored).toEqual({ effortNotice: { requested: 'HIGH', applied: null } });
  });

  it('does not resend a refusal about reasoning when no level was sent', async () => {
    replies('DEEPSEEK', {
      ok: false,
      status: 400,
      data: { error: { message: 'reasoning models need a longer prompt' } },
    });
    await expect(send(undefined, 'DEEPSEEK')).rejects.toThrow();
    expect(httpRequest).toHaveBeenCalledTimes(2);
  });
});
