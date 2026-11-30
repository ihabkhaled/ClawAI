import { Logger } from '@nestjs/common';
import { type Mock, type MockInstance, vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import {
  AiActionKind,
  AiActionMode,
  AiActionPrivacyClass,
} from '../../../../common/enums/ai-action-kind.enum';
import { BusinessException } from '../../../../common/errors/business.exception';
import * as ollamaClient from '../../utilities/ollama-generation-client.utility';
import * as cloudClient from '../../utilities/cloud-generation-client.utility';
import { CloudGenerationError } from '../../utilities/cloud-generation-error';
import { AiActionExecutionManager } from '../ai-action-execution.manager';

const mockConfig = {
  CHAT_SERVICE_URL: 'http://chat-service:4002',
  OLLAMA_SERVICE_URL: 'http://ollama-service:4008',
  AI_ACTION_REQUEST_TIMEOUT_MS: 60_000,
};

const primaryModel = { provider: 'ANTHROPIC', model: 'claude-sonnet-4', displayName: 'Sonnet' };

function makeManager(
  opts: {
    fallbackChain?: (typeof primaryModel)[];
    mode?: AiActionMode;
  } = {},
): {
  manager: AiActionExecutionManager;
  router: { resolve: Mock };
  resolver: { resolveDefaults: Mock };
  automationPreferences: { fetchLearned: Mock };
  localMeter: { run: Mock };
} {
  const router = {
    resolve: vi.fn().mockResolvedValue({
      mode: opts.mode ?? AiActionMode.MANUAL,
      primary: primaryModel,
      fallbackChain: opts.fallbackChain ?? [],
    }),
  };
  const resolver = {
    resolveDefaults: vi.fn().mockResolvedValue({ primary: null, fallbackChain: [] }),
  };
  const automationPreferences = { fetchLearned: vi.fn().mockResolvedValue([]) };
  const localMeter = {
    run: vi.fn(async (_input: unknown, generate: () => Promise<unknown>) => generate()),
  };
  const manager = new AiActionExecutionManager(
    router as never,
    resolver as never,
    automationPreferences as never,
    localMeter as never,
  );
  return { manager, router, resolver, automationPreferences, localMeter };
}

describe('AiActionExecutionManager.run', () => {
  let callSpy: MockInstance;

  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue(
      mockConfig as unknown as ReturnType<typeof AppConfig.get>,
    );
    callSpy = vi.spyOn(cloudClient, 'callCloudGenerate');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates via the resolved primary model and returns the result', async () => {
    const { manager } = makeManager();
    callSpy.mockResolvedValue({ content: 'generated text', inputTokens: 10, outputTokens: 20 });

    const result = await manager.run({
      actionKind: AiActionKind.SUMMARIZE,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'some content',
      userId: 'user-1',
    });

    expect(result.content).toBe('generated text');
    expect(result.generatedBy.provider).toBe('ANTHROPIC');
  });

  // PAYG: the cloud call spends real money and chat-service takes the
  // reservation, so it can only charge the right wallet if the acting user's id
  // travels with the request. `userId` is required on RunAiActionInput for
  // exactly this reason — a defaulted one would bill someone else.
  it('sends the acting user and the WORKSPACE_ACTION surface to chat-service', async () => {
    const { manager } = makeManager();
    callSpy.mockResolvedValue({ content: 'ok' });

    await manager.run({
      actionKind: AiActionKind.SUMMARIZE,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'ctx',
      userId: 'user-42',
    });

    expect(callSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-42',
        surface: PaygSurface.WORKSPACE_ACTION,
        provider: 'ANTHROPIC',
      }),
    );
  });

  it('tags the call with the workspace-ai-action workflow', async () => {
    const { manager } = makeManager();
    callSpy.mockResolvedValue({ content: 'ok' });

    await manager.run({
      actionKind: AiActionKind.SUMMARIZE,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'ctx',
      userId: 'user-42',
    });

    expect(callSpy).toHaveBeenCalledWith(
      expect.objectContaining({ workflow: 'workspace-ai-action' }),
    );
  });

  it('asks the router and the safety net for models limited to the acting user plan', async () => {
    const { manager, router, resolver } = makeManager({ mode: AiActionMode.AUTO });
    callSpy.mockResolvedValue({ content: 'ok' });

    await manager.run({
      actionKind: AiActionKind.SUMMARIZE,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'ctx',
      userId: 'user-42',
    });

    expect(router.resolve).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-42' }));
    expect(resolver.resolveDefaults).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-42' }),
    );
  });

  it('never appends a cloud model to a PRIVATE run through the safety net', async () => {
    const local = { provider: 'local-ollama', model: 'llama:3', displayName: 'llama (local)' };
    const cloud = { provider: 'ANTHROPIC', model: 'claude-x', displayName: 'Claude X' };
    const { manager, resolver } = makeManager({ mode: AiActionMode.AUTO });
    resolver.resolveDefaults.mockResolvedValue({ primary: cloud, fallbackChain: [local] });
    callSpy.mockRejectedValue(new Error('primary down'));
    vi.spyOn(ollamaClient, 'callOllamaGenerate').mockRejectedValue(new Error('local down'));
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(vi.fn());

    await expect(
      manager.run({
        actionKind: AiActionKind.SUMMARIZE,
        privacyClass: AiActionPrivacyClass.PRIVATE,
        context: 'ctx',
        userId: 'user-42',
      }),
    ).rejects.toMatchObject({
      details: { triedModels: ['ANTHROPIC/claude-sonnet-4', 'local-ollama/llama:3'] },
    });
    expect(callSpy).toHaveBeenCalledTimes(1);
  });

  it('meters each model in the fallback chain separately — N attempts, N calls', async () => {
    const fallbackModel = { provider: 'OPENAI', model: 'gpt-4o', displayName: 'GPT-4o' };
    const { manager } = makeManager({ fallbackChain: [fallbackModel] });
    callSpy
      .mockRejectedValueOnce(new Error('primary down'))
      .mockResolvedValueOnce({ content: 'from fallback' });

    await manager.run({
      actionKind: AiActionKind.SUMMARIZE,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'ctx',
      userId: 'user-42',
    });

    expect(callSpy).toHaveBeenCalledTimes(2);
    for (const call of callSpy.mock.calls) {
      expect(call[0]).toMatchObject({
        userId: 'user-42',
        surface: PaygSurface.WORKSPACE_ACTION,
      });
    }
  });

  it('fetches learned preferences for the given userId and actionKind, and injects them into the prompt', async () => {
    const { manager, automationPreferences } = makeManager();
    automationPreferences.fetchLearned.mockResolvedValue([
      {
        id: 'p1',
        content: 'User prefers concise drafts',
        type: 'PREFERENCE',
        createdAt: '',
        updatedAt: '',
      },
    ]);
    callSpy.mockResolvedValue({ content: 'ok' });

    await manager.run({
      actionKind: AiActionKind.DRAFT,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'ctx',
      userId: 'user-1',
    });

    expect(automationPreferences.fetchLearned).toHaveBeenCalledWith(
      'user-1',
      AiActionKind.DRAFT,
      5,
    );
    const callArgs = callSpy.mock.calls[0]?.[0] as { systemPrompt: string };
    expect(callArgs.systemPrompt).toContain('User prefers concise drafts');
  });

  it('ends at once with the quota code when chat-service says the allowance is used up', async () => {
    const { manager } = makeManager({
      fallbackChain: [{ provider: 'OPENAI', model: 'gpt-5-mini', displayName: 'mini' }],
      mode: AiActionMode.AUTO,
    });
    callSpy.mockRejectedValue(
      new CloudGenerationError(429, '{"statusCode":429,"code":"QUOTA_DAILY_EXCEEDED"}'),
    );

    await expect(
      manager.run({
        userId: 'user-1',
        actionKind: AiActionKind.SUMMARIZE,
        context: 'ticket',
        privacyClass: AiActionPrivacyClass.INTERNAL,
      }),
    ).rejects.toMatchObject({ code: 'QUOTA_DAILY_EXCEEDED', status: 429 });
    expect(callSpy).toHaveBeenCalledTimes(1);
  });

  it('throws a BusinessException when every model in the attempt chain fails', async () => {
    const { manager } = makeManager();
    callSpy.mockRejectedValue(new Error('upstream 500'));

    await expect(
      manager.run({
        actionKind: AiActionKind.SUMMARIZE,
        privacyClass: AiActionPrivacyClass.PUBLIC,
        context: 'ctx',
        userId: 'user-1',
      }),
    ).rejects.toBeInstanceOf(BusinessException);
  });

  it('falls through to the next model in the fallback chain after the primary fails', async () => {
    const fallbackModel = { provider: 'OPENAI', model: 'gpt-4o', displayName: 'GPT-4o' };
    const { manager } = makeManager({ fallbackChain: [fallbackModel] });
    callSpy
      .mockRejectedValueOnce(new Error('primary down'))
      .mockResolvedValueOnce({ content: 'from fallback' });

    const result = await manager.run({
      actionKind: AiActionKind.SUMMARIZE,
      privacyClass: AiActionPrivacyClass.PUBLIC,
      context: 'ctx',
      userId: 'user-1',
    });

    expect(result.content).toBe('from fallback');
    expect(result.generatedBy.provider).toBe('OPENAI');
  });
});
