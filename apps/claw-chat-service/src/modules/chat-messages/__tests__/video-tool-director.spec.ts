/**
 * The chat model a user picked by hand writes the storyboard of a video it asks for with `generate_video`
 * (owner decision), through the real execution chokepoint, so it is held and settled like any answer. Only the
 * model, the network and the billing account are faked.
 */
import { TokenLedgerContext } from '@claw/shared-types';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { RoutingMode } from '../../../generated/prisma';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { AssembledContext } from '../types/context.types';
import type { MediaToolLoopArgs } from '../types/media-tools.types';
import {
  asAccessControlService,
  createFakePaygAccessControl,
} from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };

const CALL = { system: 'placeholder', user: 'placeholder', maxOutputTokens: 100 };

const context = (surface?: ChatSurface): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [
      {
        id: 'm1',
        threadId: 't1',
        role: 'USER',
        content: 'make a video about rain',
        metadata: null,
        provider: null,
        model: null,
      },
    ],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    turnIntent: { kind: 'VIDEO', source: 'MODEL', confidence: 0.9 },
    ...(surface === undefined ? {} : { platformSurface: surface }),
  }) as unknown as AssembledContext;

describe('who directs a video asked with generate_video', () => {
  let account: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;
  const loop = {
    run: vi.fn(async (_args: MediaToolLoopArgs) => ({
      content: 'ok',
      provider: 'OPENAI',
      model: 'gpt-5.4-nano',
      latencyMs: 1,
      usedFallback: false,
    })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      OLLAMA_TOOL_LOOP_MAX_ITERATIONS: 5,
      OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS: 60_000,
    });
    httpRequest.mockImplementation(({ url }: { url: string }) =>
      Promise.resolve({
        ok: true,
        status: 200,
        data: url.includes('/connectors/config')
          ? { provider: 'OPENAI', apiKey: 'k', baseUrl: null }
          : {
              model: 'm',
              choices: [{ message: { content: 'a storyboard' }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 900, completion_tokens: 120 },
            },
      }),
    );
    account = createFakePaygAccessControl();
    const optional = Array.from({ length: 8 }, () => undefined);
    manager = new ChatExecutionManager(
      {
        buildPromptString: vi.fn().mockReturnValue('placeholder'),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'placeholder' }]),
      } as never,
      { checkResponseQuality: vi.fn(), shouldReRoute: vi.fn() } as never,
      { setExecutionManager: vi.fn(), shouldActivate: vi.fn().mockReturnValue(false) } as never,
      {} as never,
      { run: vi.fn() } as never,
      asAccessControlService(account),
      {} as never,
      ...(optional as []),
      undefined,
      undefined,
      undefined,
      undefined,
      loop as never,
    );
  });

  const toolCall = async (
    routingMode: string | undefined,
    surface?: ChatSurface,
    model = 'gpt-5.4-nano',
    usedFallback = false,
  ) => {
    await manager.callProvider(
      'OPENAI',
      model,
      context(surface),
      Date.now(),
      usedFallback,
      undefined,
      routingMode,
      undefined,
      surface === ChatSurface.COMPARE ? TokenLedgerContext.COMPARE : undefined,
    );
    return loop.run.mock.calls.at(-1)?.[0].directorModel;
  };

  // A normal send, a regenerate and a lab's final step all arrive here in manual mode with the picked model.
  it('is the picked model, held and settled for the user like an answer', async () => {
    const director = await toolCall(RoutingMode.MANUAL_MODEL);

    await expect(director?.(CALL)).resolves.toBe('a storyboard');
    expect(account.reserveCredit).toHaveBeenCalledTimes(1);
    expect(account.reserveCredit.mock.calls[0]?.[0]).toMatchObject({
      userId: 'user-1',
      model: 'gpt-5.4-nano',
    });
    expect(account.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', inputTokens: 900, outputTokens: 120 }),
    );
    // The storyboard call itself never offers the media tools again.
    expect(loop.run).toHaveBeenCalledTimes(1);
  });

  it('is each Compare lane own model, each billed under its own request id', async () => {
    const first = await toolCall(undefined, ChatSurface.COMPARE, 'gpt-5.4-nano');
    const second = await toolCall(undefined, ChatSurface.COMPARE, 'gpt-5.4-mini');

    await first?.(CALL);
    await second?.(CALL);

    const holds = account.reserveCredit.mock.calls.map(
      (call) => call[0] as { model: string; requestId: string },
    );
    expect(holds.map((hold) => hold.model)).toEqual(['gpt-5.4-nano', 'gpt-5.4-mini']);
    expect(new Set(holds.map((hold) => hold.requestId)).size).toBe(2);
  });

  it.each([
    ['Auto chose the model', RoutingMode.AUTO, false],
    ['the picked model failed and another one is answering', RoutingMode.MANUAL_MODEL, true],
  ])('stays the admin planner when %s', async (_name, routingMode, usedFallback) => {
    expect(await toolCall(routingMode, undefined, 'gpt-5.4-nano', usedFallback)).toBeUndefined();
  });
});
