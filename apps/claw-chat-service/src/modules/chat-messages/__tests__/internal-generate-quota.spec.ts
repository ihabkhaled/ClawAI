import { type Mock, vi } from 'vitest';
import { PaygBillingMode, PaygSurface } from '@claw/shared-types';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { InternalGenerateArgs } from '../types/internal-generate.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// 2026-11-29 billing gap: both internal generate paths CHECKED the token quota on
// Live Enhance and Highlight picks and never moved it, because auth's credit
// settlement does not touch the token windows. These pin the rule per surface:
// a surface counts exactly when chat checks its quota here, once per settled call.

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
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      AUTH_SERVICE_URL: 'http://auth:4001',
    }),
  },
}));

const CONNECTOR_OK = {
  ok: true,
  status: 200,
  data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'key' },
};
const REPLY = {
  choices: [{ message: { content: 'the answer' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 300, completion_tokens: 40 },
};
const SETTLED = { settled: true, billingMode: PaygBillingMode.SUBSCRIPTION };
const ALREADY_SETTLED = { settled: false, billingMode: PaygBillingMode.UNKNOWN };

const args = (overrides: Partial<InternalGenerateArgs> = {}): InternalGenerateArgs => ({
  userId: 'user-1',
  requestId: 'req-1',
  surface: PaygSurface.LIVE_ENHANCE,
  provider: 'OPENAI',
  model: 'gpt-5',
  systemPrompt: 'system',
  userPrompt: 'prompt',
  maxTokens: 500,
  ...overrides,
});

async function* sse(...frames: unknown[]): AsyncGenerator<string> {
  for (const frame of frames) {
    yield `data: ${JSON.stringify(frame)}\n\n`;
  }
}

describe('internal generate records token-quota usage', () => {
  let access: ReturnType<typeof createFakePaygAccessControl> & {
    assertCanUseHighlightPick: Mock;
    assertCanSendMessage: Mock;
  };
  let manager: ChatExecutionManager;

  beforeEach(() => {
    httpRequest.mockReset();
    httpStream.mockReset();
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.startsWith('http://connector')
        ? CONNECTOR_OK
        : { ok: true, status: 200, data: REPLY },
    );
    access = {
      ...createFakePaygAccessControl(),
      assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined),
      assertCanSendMessage: vi.fn().mockResolvedValue({}),
    };
    access.finalizeCredit.mockResolvedValue(SETTLED);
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

  it.each([PaygSurface.LIVE_ENHANCE, PaygSurface.HIGHLIGHT_MODELS])(
    '%s: the buffered call records its measured tokens exactly once',
    async (surface) => {
      await manager.generateOnce(args({ surface }));

      expect(access.recordUsage).toHaveBeenCalledTimes(1);
      expect(access.recordUsage).toHaveBeenCalledWith({
        userId: 'user-1',
        planId: null,
        inputTokens: 300,
        outputTokens: 40,
        cachedTokens: 0,
        reasoningTokens: 0,
        provider: 'OPENAI',
        model: 'gpt-5',
        // The hold settled, so it already wrote this call's usage row.
        settledReservationIds: ['res-1'],
      });
    },
  );

  // A caller that writes its own ledger line for the call (file translation) names the hold there.
  it('tells the caller which hold already wrote the usage row', async () => {
    const reply = await manager.generateOnce(args({ surface: PaygSurface.FILE_GENERATION }));

    expect(reply.settledReservationIds).toEqual(['res-1']);
  });

  it.each([
    ['the finalize gave no answer', undefined],
    ['another call settled the shared hold', { ...SETTLED, settled: false }],
  ])('names no hold to the caller when %s', async (_why, outcome) => {
    access.finalizeCredit.mockResolvedValue(outcome);

    const reply = await manager.generateOnce(args());

    expect(reply).not.toHaveProperty('settledReservationIds');
  });

  it('names no hold when the credit finalize gave no answer', async () => {
    access.finalizeCredit.mockResolvedValue(undefined);

    await manager.generateOnce(args());

    expect(access.recordUsage.mock.calls[0]?.[0]).not.toHaveProperty('settledReservationIds');
  });

  it.each([PaygSurface.THREADS])(
    '%s: no quota is checked here, so none is moved',
    async (surface) => {
      await manager.generateOnce(args({ surface }));

      expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
      expect(access.recordUsage).not.toHaveBeenCalled();
    },
  );

  // Owner decision 2026-11-30: Workspace AI actions count against the user's token limits.
  it('WORKSPACE_ACTION: the token quota is checked before the call and counted after it', async () => {
    await manager.generateOnce(args({ surface: PaygSurface.WORKSPACE_ACTION }));

    // The quota only: workspace-service checks the model against the plan itself.
    expect(access['assertCanSendMessage']).toHaveBeenCalledWith('user-1', {
      promptTokens: expect.any(Number),
    });
    expect(access.recordUsage).toHaveBeenCalledTimes(1);
    expect(access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 300, outputTokens: 40 }),
    );
  });

  it('WORKSPACE_ACTION: a used-up allowance calls no provider and takes no hold', async () => {
    (access['assertCanSendMessage'] as Mock).mockRejectedValue(new Error('QUOTA_DAILY_EXCEEDED'));

    await expect(
      manager.generateOnce(args({ surface: PaygSurface.WORKSPACE_ACTION })),
    ).rejects.toThrow('QUOTA_DAILY_EXCEEDED');

    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('counts an unmetered call too (local model, administrator, metering off)', async () => {
    access.finalizeCredit.mockResolvedValue(undefined);

    await manager.generateOnce(args());

    expect(access.recordUsage).toHaveBeenCalledTimes(1);
  });

  it('a replay that shared the first call hold is not counted a second time', async () => {
    access.finalizeCredit.mockResolvedValueOnce(SETTLED).mockResolvedValueOnce(ALREADY_SETTLED);

    await manager.generateOnce(args());
    await manager.generateOnce(args());

    expect(access.recordUsage).toHaveBeenCalledTimes(1);
  });

  it('a failed provider call records nothing', async () => {
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.startsWith('http://connector')
        ? CONNECTOR_OK
        : { ok: false, status: 500, data: {} },
    );

    await expect(manager.generateOnce(args())).rejects.toThrow();

    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('a refused gate records nothing', async () => {
    access.assertCanSendMessage.mockRejectedValue(new Error('quota'));

    await expect(manager.generateOnce(args())).rejects.toThrow('quota');

    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('the streaming path records the stream usage exactly once', async () => {
    httpStream.mockResolvedValue({
      ok: true,
      status: 200,
      chunks: sse(
        { choices: [{ delta: { content: 'streamed answer' } }] },
        { choices: [], usage: { prompt_tokens: 210, completion_tokens: 30 } },
      ),
    });

    await manager.generateOnceStream(args(), {
      signal: new AbortController().signal,
      onActivity: vi.fn(),
    });

    expect(access.recordUsage).toHaveBeenCalledTimes(1);
    expect(access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 210, outputTokens: 30 }),
    );
  });

  it('a cancel after text records the same estimate the credit is settled on', async () => {
    const caller = new AbortController();
    httpStream.mockResolvedValue({
      ok: true,
      status: 200,
      chunks: (async function* chunks(): AsyncGenerator<string> {
        yield `data: ${JSON.stringify({ choices: [{ delta: { content: 'x'.repeat(400) } }] })}\n\n`;
        caller.abort();
        throw new Error('aborted');
      })(),
    });

    await expect(
      manager.generateOnceStream(args(), { signal: caller.signal, onActivity: vi.fn() }),
    ).rejects.toThrow();

    const settledOn = access.finalizeCredit.mock.calls[0]?.[1] as {
      promptTokens: number;
      completionTokens: number;
    };
    expect(access.recordUsage).toHaveBeenCalledTimes(1);
    expect(access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: settledOn.promptTokens,
        outputTokens: settledOn.completionTokens,
        provider: 'OPENAI',
        model: 'gpt-5',
      }),
    );
  });
});
