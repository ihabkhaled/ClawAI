import { type Mock, type MockInstance, vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import { BusinessException } from '../../../../common/errors/business.exception';
import * as cloudClient from '../../../ai-actions/utilities/cloud-generation-client.utility';
import { ChainNlDraftManager } from '../chain-nl-draft.manager';

const mockConfig = {
  CHAT_SERVICE_URL: 'http://chat-service:4002',
  OLLAMA_SERVICE_URL: 'http://ollama-service:4008',
  AI_ACTION_REQUEST_TIMEOUT_MS: 60_000,
};

const primaryModel = { provider: 'ANTHROPIC', model: 'claude-sonnet-4', displayName: 'Sonnet' };

function makeDeps(
  opts: {
    connectors?: Array<{ id: string; provider: string; encryptedTokens: string | null }>;
    primary?: typeof primaryModel | null;
    fallbackChain?: (typeof primaryModel)[];
  } = {},
): {
  manager: ChainNlDraftManager;
  connectorRepo: { findAllByUser: Mock };
  modelResolver: { resolveDefaults: Mock };
} {
  const connectors = opts.connectors ?? [
    { id: 'jira-1', provider: 'JIRA', encryptedTokens: 'enc' },
  ];
  const connectorRepo = {
    findAllByUser: vi.fn().mockResolvedValue({ data: connectors, total: connectors.length }),
  };
  const modelResolver = {
    resolveDefaults: vi.fn().mockResolvedValue({
      primary: opts.primary === undefined ? primaryModel : opts.primary,
      fallbackChain: opts.fallbackChain ?? [],
    }),
  };
  const localMeter = {
    run: vi.fn(async (_input: unknown, generate: () => Promise<unknown>) => generate()),
  };
  const manager = new ChainNlDraftManager(
    connectorRepo as never,
    modelResolver as never,
    localMeter as never,
  );
  return { manager, connectorRepo, modelResolver };
}

describe('ChainNlDraftManager.draft', () => {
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

  it('returns the parsed dsl when the model responds with valid JSON on the first try', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({
      content: JSON.stringify({
        steps: [{ id: 's1', connectorId: 'jira-1', actionType: 'CREATE_TICKET', payload: {} }],
      }),
    });

    const dsl = await manager.draft('u1', 'file a jira ticket');

    expect(callSpy).toHaveBeenCalledTimes(1);
    expect(dsl.steps).toHaveLength(1);
    expect(dsl.steps[0]?.connectorId).toBe('jira-1');
  });

  it('strips a markdown code fence before parsing', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({
      content:
        '```json\n{"steps":[{"id":"s1","connectorId":"jira-1","actionType":"CREATE_TICKET","payload":{}}]}\n```',
    });

    const dsl = await manager.draft('u1', 'file a jira ticket');

    expect(dsl.steps).toHaveLength(1);
  });

  it('accepts an empty steps array as a valid "nothing matched" response', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({ content: '{"steps":[]}' });

    const dsl = await manager.draft('u1', 'do something unrelated to any connector');

    expect(dsl.steps).toEqual([]);
  });

  it('retries once on the same model with the parse error appended, then succeeds', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValueOnce({ content: 'not json at all' }).mockResolvedValueOnce({
      content: JSON.stringify({
        steps: [{ id: 's1', connectorId: 'jira-1', actionType: 'CREATE_TICKET', payload: {} }],
      }),
    });

    const dsl = await manager.draft('u1', 'file a jira ticket');

    expect(callSpy).toHaveBeenCalledTimes(2);
    expect(dsl.steps).toHaveLength(1);
    const secondCallArgs = callSpy.mock.calls[1]?.[0] as { userPrompt: string };
    expect(secondCallArgs.userPrompt).toContain('not valid JSON');
  });

  it("rejects a connectorId the model invented (not one of the caller's connectors)", async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({
      content: JSON.stringify({
        steps: [{ id: 's1', connectorId: 'made-up', actionType: 'CREATE_TICKET', payload: {} }],
      }),
    });

    await expect(manager.draft('u1', 'file a jira ticket')).rejects.toBeInstanceOf(
      BusinessException,
    );
    // 1 primary attempt x MAX_NL_DRAFT_ATTEMPTS_PER_MODEL retries, no fallback models configured
    expect(callSpy).toHaveBeenCalledTimes(2);
  });

  it('throws CHAIN_NL_DRAFT_FAILED after exhausting all attempts on all models', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({ content: 'garbage' });

    await expect(manager.draft('u1', 'file a jira ticket')).rejects.toMatchObject({
      code: 'CHAIN_NL_DRAFT_FAILED',
    });
  });

  it('throws NO_CONNECTORS when the caller has no authenticated connectors', async () => {
    const { manager } = makeDeps({ connectors: [] });

    await expect(manager.draft('u1', 'file a jira ticket')).rejects.toMatchObject({
      code: 'NO_CONNECTORS',
    });
    expect(callSpy).not.toHaveBeenCalled();
  });

  it('ignores connectors with no stored tokens (unauthenticated)', async () => {
    const { manager } = makeDeps({
      connectors: [{ id: 'jira-1', provider: 'JIRA', encryptedTokens: null }],
    });

    await expect(manager.draft('u1', 'file a jira ticket')).rejects.toMatchObject({
      code: 'NO_CONNECTORS',
    });
  });

  it('throws NO_MODEL_AVAILABLE when the resolver has no default model', async () => {
    const { manager } = makeDeps({ primary: null });

    await expect(manager.draft('u1', 'file a jira ticket')).rejects.toMatchObject({
      code: 'NO_MODEL_AVAILABLE',
    });
    expect(callSpy).not.toHaveBeenCalled();
  });

  it('falls through to the next model in the fallback chain after exhausting the primary', async () => {
    const fallbackModel = { provider: 'OPENAI', model: 'gpt-4o', displayName: 'GPT-4o' };
    const { manager } = makeDeps({ fallbackChain: [fallbackModel] });
    callSpy
      .mockResolvedValueOnce({ content: 'garbage' })
      .mockResolvedValueOnce({ content: 'garbage' })
      .mockResolvedValueOnce({
        content: JSON.stringify({
          steps: [{ id: 's1', connectorId: 'jira-1', actionType: 'CREATE_TICKET', payload: {} }],
        }),
      });

    const dsl = await manager.draft('u1', 'file a jira ticket');

    expect(callSpy).toHaveBeenCalledTimes(3);
    expect(dsl.steps).toHaveLength(1);
    expect(callSpy.mock.calls[2]?.[0]).toMatchObject({ provider: 'OPENAI', model: 'gpt-4o' });
  });

  // PAYG (U10): the NL draft reaches a paid model through chat-service, which is
  // where the reservation is taken. The drafting user's id has to travel with
  // the request or the spend lands on nobody's wallet.
  it('sends the drafting user and the WORKSPACE_ACTION surface to chat-service', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({
      content: JSON.stringify({
        steps: [{ id: 's1', connectorId: 'jira-1', actionType: 'CREATE_TICKET', payload: {} }],
      }),
    });

    await manager.draft('u1', 'file a jira ticket');

    expect(callSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        surface: PaygSurface.WORKSPACE_ACTION,
      }),
    );
  });

  it('stops trying further models once the overall deadline has passed, with a coded 504', async () => {
    const { manager } = makeDeps({
      fallbackChain: [
        { ...primaryModel, model: 'second' },
        { ...primaryModel, model: 'third' },
      ],
    });
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    callSpy.mockImplementation(async () => {
      now += 30_000;
      return { content: 'not json' };
    });

    const failure = await manager.draft('u1', 'file a jira ticket').catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(BusinessException);
    const err = failure as BusinessException;
    expect(err.code).toBe('CHAIN_NL_DRAFT_TIMED_OUT');
    expect(err.getStatus()).toBe(504);
    expect(callSpy).toHaveBeenCalledTimes(2);
  });

  it('caps each call timeout to the time left before the deadline', async () => {
    const { manager } = makeDeps();
    callSpy.mockResolvedValue({
      content: JSON.stringify({
        steps: [{ id: 's1', connectorId: 'jira-1', actionType: 'CREATE_TICKET', payload: {} }],
      }),
    });

    await manager.draft('u1', 'file a jira ticket');

    const arg = callSpy.mock.calls[0]?.[0] as { timeoutMs: number };
    expect(arg.timeoutMs).toBeLessThanOrEqual(45_000);
  });
});
