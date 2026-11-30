import { type Mock, vi } from 'vitest';

import { LOCAL_ONLY_BLOCKED_CODE } from '../constants/local-only.constants';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import type { MessageRoutedData } from '../types/execution.types';
import {
  assertLocalOnlyAllows,
  currentLocalOnlyTurn,
  localOnlyTurnOf,
  runInLocalOnlyScope,
} from '../utilities/local-only-turn.utility';
import { routedAnswerTargets } from '../utilities/routed-answer-targets.utility';

// 2026-11-29 privacy: on a local-only turn no helper may send the turn to a cloud model. The two
// places every call passes are the model-call chokepoint and the shared planner's one send.

vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
}));
const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      ROUTING_SERVICE_URL: 'http://routing:4004',
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      CONNECTOR_SERVICE_URL: 'http://connector:4003',
      INTER_SERVICE_AUTH_TOKEN: 'unit',
    }),
  },
}));

const strict = () => localOnlyTurnOf('LOCAL_ONLY', 'AUTO', []);
// A manual pick on a privacy-first or local-only conversation: the user's own choice for that message.
const pickedOnPrivateThread = () =>
  localOnlyTurnOf('MANUAL_MODEL', 'PRIVACY_FIRST', [
    { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
  ]);

const context = {
  userId: 'u1',
  threadMessages: [{ id: 'um-1', threadId: 't1', role: 'USER', content: 'private words' }],
  fileContents: [],
} as unknown as AssembledContext;

describe('which cloud models a local-only turn may reach', () => {
  const refusal = (provider: string, model: string): unknown => {
    try {
      assertLocalOnlyAllows(provider, model);
      return null;
    } catch (error: unknown) {
      return (error as { code?: string }).code;
    }
  };

  it('is not a local-only turn when neither the message nor the thread is', () => {
    expect(localOnlyTurnOf('AUTO', 'MANUAL_MODEL', [])).toBeUndefined();
    runInLocalOnlyScope(localOnlyTurnOf('AUTO', 'AUTO', []), () => {
      expect(currentLocalOnlyTurn()).toBeUndefined();
      expect(refusal('GEMINI', 'gemini-2.5-flash')).toBeNull();
    });
  });

  it('a LOCAL_ONLY message reaches no cloud model, even one routing named', () => {
    const turn = localOnlyTurnOf('LOCAL_ONLY', 'AUTO', [{ provider: 'GEMINI', model: 'flash' }]);

    runInLocalOnlyScope(turn, () => {
      expect(refusal('GEMINI', 'flash')).toBe(LOCAL_ONLY_BLOCKED_CODE);
      expect(refusal('OLLAMA', 'gpt-oss:120b')).toBe(LOCAL_ONLY_BLOCKED_CODE);
      expect(refusal('local-ollama', 'gpt-oss:120b-cloud')).toBe(LOCAL_ONLY_BLOCKED_CODE);
      expect(refusal('local-ollama', 'gemma3:4b')).toBeNull();
      expect(refusal('local-llamacpp', 'qwen')).toBeNull();
      expect(refusal('LLAMACPP', 'qwen')).toBeNull();
      // Generation providers are routed to the local runtime before they get here.
      expect(refusal('FILE_GENERATION', 'document')).toBeNull();
    });
  });

  it('a PRIVACY_FIRST message reaches no cloud model, even one routing named', () => {
    const turn = localOnlyTurnOf('PRIVACY_FIRST', 'AUTO', [{ provider: 'GEMINI', model: 'flash' }]);

    runInLocalOnlyScope(turn, () => {
      expect(refusal('GEMINI', 'flash')).toBe(LOCAL_ONLY_BLOCKED_CODE);
      expect(refusal('local-ollama', 'gemma3:4b')).toBeNull();
    });
  });

  it('a manual pick on a local-only thread keeps only the answering models', () => {
    runInLocalOnlyScope(pickedOnPrivateThread(), () => {
      expect(refusal('ANTHROPIC', 'claude-sonnet-4')).toBeNull();
      expect(refusal('ANTHROPIC', 'claude-opus-4')).toBe(LOCAL_ONLY_BLOCKED_CODE);
      expect(refusal('GEMINI', 'gemini-2.5-flash')).toBe(LOCAL_ONLY_BLOCKED_CODE);
    });
  });

  it('the scope follows the work a turn starts, and ends with it', async () => {
    const seen = await runInLocalOnlyScope(strict(), async () => {
      await new Promise((done) => setTimeout(done, 1));
      return currentLocalOnlyTurn() !== undefined;
    });

    expect(seen).toBe(true);
    expect(currentLocalOnlyTurn()).toBeUndefined();
  });

  it('the answering models are the selection, its fallbacks and a picked model substitutes', () => {
    const targets = routedAnswerTargets({
      selectedProvider: 'A',
      selectedModel: 'a',
      fallbackProvider: 'B',
      fallbackModel: 'b',
      fallbackChain: [{ provider: 'C', model: 'c' }],
      pickedModelSubstitutes: [{ provider: 'D', model: 'd' }],
    } as unknown as MessageRoutedData);

    expect(targets.map((target) => `${target.provider}/${target.model}`)).toEqual(
      expect.arrayContaining(['A/a', 'B/b', 'C/c', 'D/d']),
    );
  });
});

describe('the model-call chokepoint', () => {
  let dialled: Mock;
  let streamed: Mock;
  let manager: Record<string, (...args: unknown[]) => Promise<unknown>>;

  beforeEach(() => {
    dialled = vi.fn().mockResolvedValue({ content: 'described by a cloud model' });
    streamed = vi.fn().mockResolvedValue({ content: 'streamed' });
    // The real prototype methods; only what sits behind the guard is replaced.
    manager = Object.assign(Object.create(ChatExecutionManager.prototype), {
      routeProviderCall: dialled,
      streamPreparedCandidate: streamed,
      logger: { log: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    }) as typeof manager;
  });

  const call = (provider: string, model: string): Promise<unknown> =>
    manager['callProvider']!(provider, model, context, Date.now(), false);

  it('refuses a cloud call before anything behind it runs', async () => {
    await expect(
      runInLocalOnlyScope(strict(), () => call('GEMINI', 'gemini-2.5-flash')),
    ).rejects.toMatchObject({ code: LOCAL_ONLY_BLOCKED_CODE });

    expect(dialled).not.toHaveBeenCalled();
  });

  it('refuses a cloud stream the same way', async () => {
    const stream = runInLocalOnlyScope(strict(), () =>
      manager['streamCandidate']!(
        { provider: 'OPENAI', model: 'gpt-4o' },
        context,
        Date.now(),
        false,
        undefined,
        undefined,
        { threadId: 't1' },
      ),
    );

    await expect(stream).rejects.toMatchObject({ code: LOCAL_ONLY_BLOCKED_CODE });
    expect(streamed).not.toHaveBeenCalled();
  });

  it('lets a local model and the picked answer on a private thread through', async () => {
    await runInLocalOnlyScope(strict(), () => call('local-ollama', 'gemma3:4b'));
    await runInLocalOnlyScope(pickedOnPrivateThread(), () => call('ANTHROPIC', 'claude-sonnet-4'));

    expect(dialled).toHaveBeenCalledTimes(2);
  });

  it('outside a local-only turn a cloud call is unchanged', async () => {
    await call('GEMINI', 'gemini-2.5-flash');

    expect(dialled).toHaveBeenCalledTimes(1);
  });

  it('the image-prompt helper never sends the attached picture to a cloud vision model', async () => {
    const prompt = await runInLocalOnlyScope(strict(), () =>
      manager['buildImagePromptFromVision']!('draw one like this', context),
    );

    expect(prompt).toBe('draw one like this');
    expect(dialled).not.toHaveBeenCalled();
  });
});

describe('the shared planner (gate, council, gap check, save and search judges)', () => {
  const candidate = (provider: string, modelAlias: string) => ({
    provider,
    modelAlias,
    maxTokens: 64,
    timeoutMs: 1000,
  });
  const cloud = candidate('OLLAMA_CLOUD', 'gpt-oss:20b');
  const forwarded = candidate('OLLAMA', 'qwen3-coder:480b-cloud');
  const local = candidate('OLLAMA', 'qwen3:1.7b');
  const urls = (): string[] =>
    httpRequest.mock.calls.map((args) => String((args[0] as { url: string }).url));

  const serve = (candidates: readonly unknown[]): void => {
    httpRequest.mockImplementation(async (options: { url: string }) => {
      if (options.url.includes('/candidates')) {
        return { ok: true, status: 200, data: candidates };
      }
      if (options.url.includes('connectors/config')) {
        return { ok: true, status: 200, data: { apiKey: 'unit', baseUrl: '' } };
      }
      return {
        ok: true,
        status: 200,
        data: {
          response: '{"needsWeb":true,"reason":"r"}',
          message: { content: '{"needsWeb":true,"reason":"r"}' },
        },
      };
    });
  };

  beforeEach(() => {
    httpRequest.mockReset();
  });

  it('sends a local-only turn to local candidates only', async () => {
    serve([cloud, forwarded, local]);

    const answer = await runInLocalOnlyScope(strict(), () =>
      new ResearchGateService().askPlanner('private words', 16, (raw) => raw),
    );

    expect(answer).toContain('needsWeb');
    expect(urls().filter((url) => !url.includes('/candidates'))).toEqual([
      'http://ollama:4008/api/v1/ollama/generate',
    ]);
    const sent = httpRequest.mock.calls.at(-1)?.[0] as { body: { model: string } };
    expect(sent.body.model).toBe('qwen3:1.7b');
  });

  it('answers nothing, and sends nothing, when every candidate is a cloud model', async () => {
    serve([cloud, forwarded]);

    const answer = await runInLocalOnlyScope(strict(), () =>
      new ResearchGateService().askPlanner('private words', 16, (raw) => raw),
    );

    expect(answer).toBeNull();
    expect(urls().filter((url) => !url.includes('/candidates'))).toEqual([]);
  });

  it('keeps a local-only verdict out of the cache everyone else reads', async () => {
    serve([cloud]);
    const gate = new ResearchGateService();

    const inside = await runInLocalOnlyScope(strict(), () => gate.needsWeb('what changed today'));
    const outside = await gate.needsWeb('what changed today');

    expect(inside.needsWeb).toBe(false);
    expect(outside.needsWeb).toBe(true);
  });
});
