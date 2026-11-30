import { type Mock, vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import { internalGenerateSchema } from '../dto/internal-generate.dto';
import type { InternalGenerateArgs } from '../types/internal-generate.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : Object.entries(record).find(([k]) => k === key)?.[1],
  buildFileDeliveryEntries: vi.fn().mockReturnValue([]),
}));

const { httpRequest, httpStream } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
  httpStream: Mock;
};
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      AUTH_SERVICE_URL: 'http://auth:4001',
    }),
  },
}));

const BODY = {
  userId: 'user-free',
  requestId: 'hlm:job1:model:0:batch:0:0',
  surface: PaygSurface.HIGHLIGHT_MODELS,
  provider: 'OPENAI',
  model: 'gpt-5-mini',
  systemPrompt: 'judge',
  userPrompt: 'candidates',
  maxTokens: 500,
  platformPaid: true as const,
};

const CONNECTOR_REPLY = {
  ok: true,
  status: 200,
  data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k' },
};

const REPLY = {
  choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 300, completion_tokens: 20 },
};

describe('internalGenerateSchema and platform-paid highlight calls', () => {
  const accepts = (body: unknown): boolean => internalGenerateSchema.safeParse(body).success;

  it('takes platformPaid on the highlight models surface, and the old body without it', () => {
    expect(accepts(BODY)).toBe(true);
    expect(accepts({ ...BODY, platformPaid: undefined })).toBe(true);
  });

  it.each([
    PaygSurface.CHAT,
    PaygSurface.LIVE_ENHANCE,
    PaygSurface.WORKSPACE_ACTION,
    PaygSurface.HIGHLIGHT_STUDIO,
  ])('refuses platformPaid on %s', (surface) => {
    expect(accepts({ ...BODY, surface })).toBe(false);
  });

  it('refuses platformPaid on a Threads call, budget and all', () => {
    expect(accepts({ ...BODY, surface: PaygSurface.THREADS, threadJobBudgetId: 'b1' })).toBe(false);
  });

  it('requires the caller to state the output bound', () => {
    expect(accepts({ ...BODY, maxTokens: undefined })).toBe(false);
  });

  it.each([false, 'true', 1, null])('refuses platformPaid=%j', (value) => {
    expect(accepts({ ...BODY, platformPaid: value })).toBe(false);
  });
});

describe('a platform-paid highlight call', () => {
  let access: ReturnType<typeof createFakePaygAccessControl> & {
    assertCanUseHighlightPick: Mock;
    assertCanUsePlatformHighlightPick: Mock;
  };
  let manager: ChatExecutionManager;
  let providerBodies: Array<Record<string, unknown>>;

  const args = (overrides: Partial<InternalGenerateArgs> = {}): InternalGenerateArgs => ({
    ...BODY,
    ...overrides,
  });

  const provider = (status = 200, reply: unknown = REPLY): void => {
    httpRequest.mockImplementation(async (options: { url: string; body?: object }) => {
      if (options.url.startsWith('http://connector')) {
        return CONNECTOR_REPLY;
      }
      providerBodies.push((options.body ?? {}) as Record<string, unknown>);
      return { ok: status < 300, status, data: reply };
    });
  };

  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  beforeEach(() => {
    providerBodies = [];
    httpRequest.mockReset();
    httpStream.mockReset();
    access = {
      ...createFakePaygAccessControl(),
      assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined),
      assertCanUsePlatformHighlightPick: vi.fn().mockResolvedValue(undefined),
    };
    manager = new ChatExecutionManager(
      {} as unknown as ContextAssemblyManager,
      {} as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      { emitProgressStage: vi.fn(), emitError: vi.fn() } as unknown as ChatStreamService,
      {} as unknown as SearchFirstManager,
      access as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      {} as unknown as LocalModelSelectionService,
    );
  });

  it('checks the pick without the user quota, takes no wallet hold and records no usage', async () => {
    provider();

    const reply = await manager.generateOnce(args());
    await settle();

    expect(access.assertCanUsePlatformHighlightPick).toHaveBeenCalledWith('user-free', {
      provider: 'OPENAI',
      model: 'gpt-5-mini',
      promptTokens: Math.ceil('judge\ncandidates'.length / 4),
      hasImages: false,
    });
    expect(access.assertCanUseHighlightPick).not.toHaveBeenCalled();
    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
    expect(reply).toMatchObject({
      content: '{"ok":true}',
      inputTokens: 300,
      outputTokens: 20,
      platformPaid: true,
      clamped: false,
    });
    expect(reply).not.toHaveProperty('costMicroUsd');
  });

  it('sends the caller-stated output bound to the provider', async () => {
    provider();

    await manager.generateOnce(args({ maxTokens: 321 }));

    const body = providerBodies[0] ?? {};
    expect(body['max_tokens'] ?? body['max_completion_tokens']).toBe(321);
  });

  it('never calls the provider when the plan check refuses', async () => {
    provider();
    access.assertCanUsePlatformHighlightPick.mockRejectedValue(new Error('refused'));

    await expect(manager.generateOnce(args())).rejects.toThrow('refused');

    expect(providerBodies).toHaveLength(0);
    expect(access.reserveCredit).not.toHaveBeenCalled();
  });

  it('keeps a paid job on the user hold and usage record exactly as before', async () => {
    provider();

    const reply = await manager.generateOnce(args({ platformPaid: undefined }));
    await settle();

    expect(access.assertCanUseHighlightPick).toHaveBeenCalled();
    expect(access.assertCanUsePlatformHighlightPick).not.toHaveBeenCalled();
    expect(access.reserveCredit).toHaveBeenCalled();
    expect(access.recordUsage).toHaveBeenCalled();
    expect(reply).not.toHaveProperty('platformPaid');
  });

  it('records no user usage when a streamed platform call is cancelled after text', async () => {
    const controller = new AbortController();
    provider();
    httpStream.mockResolvedValue({
      ok: true,
      status: 200,
      chunks: (async function* () {
        yield 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n';
        controller.abort();
        throw new Error('aborted');
      })(),
    });

    await expect(
      manager.generateOnceStream(args(), { signal: controller.signal, onActivity: () => {} }),
    ).rejects.toBeDefined();
    await settle();

    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
  });
});

describe('audio token counts reach the credit finalize (2026-11-30)', () => {
  it('passes a streamed audio and cached-audio count to finalize', async () => {
    const access = {
      ...createFakePaygAccessControl(),
      assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined),
    };
    const manager = new ChatExecutionManager(
      {} as unknown as ContextAssemblyManager,
      {} as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      { emitProgressStage: vi.fn(), emitError: vi.fn() } as unknown as ChatStreamService,
      {} as unknown as SearchFirstManager,
      access as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      {} as unknown as LocalModelSelectionService,
    );
    httpRequest.mockResolvedValue(CONNECTOR_REPLY);
    httpStream.mockResolvedValue({
      ok: true,
      status: 200,
      chunks: (async function* () {
        yield 'data: {"choices":[{"delta":{"content":"heard"}}]}\n\n';
        yield 'data: {"choices":[],"usage":{"prompt_tokens":900,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":500,"audio_tokens":800,"cached_tokens_details":{"audio_tokens":450}}}}\n\n';
      })(),
    });

    await manager.generateOnceStream(
      { ...BODY, platformPaid: undefined },
      { signal: new AbortController().signal, onActivity: () => {} },
    );

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toMatchObject({
      cachedPromptTokens: 500,
      audioPromptTokens: 800,
      cachedAudioPromptTokens: 450,
    });
  });
});
