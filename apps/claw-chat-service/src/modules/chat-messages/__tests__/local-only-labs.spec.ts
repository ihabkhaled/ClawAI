import { vi } from 'vitest';
import { TokenLedgerContext } from '@claw/shared-types';

import { RoutingMode } from '../../../generated/prisma';
import { MediaFinalStepManager } from '../managers/media-final-step.manager';
import type { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { MediaToolLoopManager } from '../managers/media-tool-loop.manager';
import { ChatContextGatewayManager } from '../managers/chat-context-gateway.manager';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AssembledContext } from '../types/context.types';
import type { MessageRoutedData } from '../types/execution.types';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import { routedAnswerTargets } from '../utilities/routed-answer-targets.utility';

const { httpRequest } = vi.hoisted(() => ({ httpRequest: vi.fn() }));
vi.mock('../../../common/utilities/http-client.utility', () => ({ httpRequest }));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ OLLAMA_SERVICE_URL: 'http://ollama:4008' }) },
}));

const labTurn = localOnlyTurnOf(RoutingMode.LOCAL_ONLY, RoutingMode.LOCAL_ONLY, []);

const context = (content: string): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 'thread-1', role: 'USER', content }],
  }) as unknown as AssembledContext;

describe('local-only labs make no media with a cloud generator', () => {
  const callProvider = vi.fn();
  const generateDirect = vi.fn(async () => ({ cancelled: false, generations: [] }));
  const manager = new MediaFinalStepManager(
    { callProvider } as unknown as ChatExecutionManager,
    { generateDirect } as unknown as MediaToolLoopManager,
  );
  const finalize = (): Promise<unknown> =>
    manager.finalize({
      context: context('create an image of a red fox'),
      threadSettings: undefined,
      provider: 'local-ollama',
      model: 'gemma3:4b',
      ledgerContext: TokenLedgerContext.CONSENSUS,
      answer: 'A red fox.',
    });

  beforeEach(() => vi.clearAllMocks());

  it('keeps the answer and calls no image generator inside a local-only scope', async () => {
    await expect(runInLocalOnlyScope(labTurn, finalize)).resolves.toEqual({
      content: 'A red fox.',
    });
    expect(generateDirect).not.toHaveBeenCalled();
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('still makes media outside one', async () => {
    await finalize();

    expect(generateDirect).toHaveBeenCalled();
  });
});

describe('the shared lab context on a local-only run', () => {
  const assemble = vi.fn(async () => ({
    ...context('look at this'),
    memories: [],
    fileContents: [],
    contextPackItems: [],
  }));
  const gateway = new ChatContextGatewayManager(
    { findRecentByThreadId: vi.fn(async () => []) } as never,
    { findById: vi.fn(async () => null) } as never,
    { assemble } as never,
    { find: vi.fn(async () => null) } as never,
  );
  const build = (): Promise<{ context: AssembledContext }> =>
    gateway.build({ userId: 'user-1', threadId: null, surface: ChatSurface.COMPARE });

  it('lets only local vision helpers look at attachments', async () => {
    const bundle = await runInLocalOnlyScope(labTurn, build);

    expect(bundle.context.mediaLocalOnly).toBe(true);
  });

  it('changes nothing outside a local-only run', async () => {
    const bundle = await build();

    expect(bundle.context.mediaLocalOnly).toBeUndefined();
  });
});

describe('local model defaults', () => {
  it('never offers an Ollama cloud tag as a local model', async () => {
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        models: [
          { name: 'kimi-k2.6', tag: 'cloud', roles: ['LOCAL_FALLBACK_CHAT'], sizeBytes: 9e12 },
          { name: 'gemma3', tag: '4b', roles: [], sizeBytes: 10 },
        ],
      },
    });
    const service = new LocalModelSelectionService();

    await expect(service.listInstalledModelNames()).resolves.toEqual(['gemma3:4b']);
    await expect(service.resolveDefaultModel()).resolves.toBe('gemma3:4b');
  });
});

describe('which cloud models a local-only turn may still answer with', () => {
  const payload = (selected: { provider: string; model: string }): MessageRoutedData =>
    ({
      messageId: 'm1',
      threadId: 't1',
      selectedProvider: selected.provider,
      selectedModel: selected.model,
      routingMode: 'MANUAL_MODEL',
      timestamp: new Date().toISOString(),
      fallbackProvider: 'GEMINI',
      fallbackModel: 'gemini-2.5-flash',
      fallbackChain: [{ provider: 'local-ollama', model: 'gemma3:4b' }],
    }) as MessageRoutedData;

  it('never falls back to a cloud model when the answer model is local', () => {
    const targets = routedAnswerTargets(payload({ provider: 'local-ollama', model: 'llama3.2' }));

    expect(targets.map((target) => target.provider)).not.toContain('GEMINI');
  });

  it('keeps routing own cloud answer when routing chose a cloud model', () => {
    const targets = routedAnswerTargets(payload({ provider: 'OPENAI', model: 'gpt-4o' }));

    expect(targets.map((target) => target.provider)).toContain('GEMINI');
  });
});
