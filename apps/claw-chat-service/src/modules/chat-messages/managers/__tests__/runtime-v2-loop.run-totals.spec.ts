import { describe, expect, it, vi } from 'vitest';

import type { RuntimeResultDto } from '../../dto/runtime-v2.dto';
import { RuntimeV2StepUsageStore } from '../../repositories/runtime-v2-step-usage.store';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    }),
  },
}));

// The answer of a coding-agent run carries what the WHOLE run used, not only its
// last model call: the web chat and the editor extension then show one number.
// The totals come from a per-run record kept in Redis (so a run that moves
// between replicas keeps them), written once per paid call under a key that is
// the same when a result is delivered again.

const definition = {
  schemaVersion: '2.0',
  name: 'workspace.files',
  version: '2.0.0',
  description: 'Bounded workspace discovery.',
  operations: ['list'],
  riskClasses: ['inspect'],
  targetIds: ['target:workspace'],
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};
const binding: RuntimeV2BoundInput = {
  ownerId: 'owner-1',
  threadId: 'thread-1',
  messageId: 'origin-1',
  clientRequestId: 'client-1',
  startIdempotencyKey: 'start-1',
  runId: 'run-1',
  generation: 'generation-1',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: `sha256:${'b'.repeat(64)}`,
  toolDefinitions: [definition],
  provider: 'OPENAI',
  model: 'gpt-4o',
  claimId: 'claim-1',
  ttlSeconds: 900,
} as never;

const wrongTool = JSON.stringify({
  kind: 'tool',
  toolName: 'workspace.shell',
  toolVersion: '2.0.0',
  operation: 'list',
  arguments: {},
  targetId: 'target:workspace',
});
const answer = '{"kind":"final","content":"The workspace holds three files: a, b and c."}';

function result(key: string): RuntimeResultDto {
  return {
    generation: 'generation-1',
    idempotencyKey: key,
    epochs: binding.epochs,
    result: {
      schemaVersion: '2.0',
      invocationId: 'invocation-1',
      status: 'succeeded',
      structured: { observed: true },
      receipt: {
        schemaVersion: '2.0',
        receiptId: 'receipt-1',
        invocationId: 'invocation-1',
        argumentHash: `sha256:${'c'.repeat(64)}`,
        startedAt: '2026-09-30T10:00:00.000Z',
        completedAt: '2026-09-30T10:00:01.000Z',
        durationMs: 1_000,
        outputBytes: 10,
        truncated: false,
        redactionApplied: false,
      },
      continuation: { action: 'continue', nextTurnId: 'turn-2' },
    },
  };
}

type Reply = {
  content: string;
  inputTokens: number;
  outputTokens: number;
  cachedPromptTokens?: number;
};
const reply = (
  content: string,
  inputTokens: number,
  outputTokens: number,
  cached?: number,
): Reply => ({
  content,
  inputTokens,
  outputTokens,
  ...(cached === undefined ? {} : { cachedPromptTokens: cached }),
});

/** A Redis hash standing in for the shared one every replica talks to. */
function sharedRedis(): { evalFailFast: ReturnType<typeof vi.fn>; hash: Map<string, string> } {
  const hash = new Map<string, string>();
  const evalFailFast = vi.fn((script: string, _keys: string[], args: string[]) => {
    if (script.includes('read-steps')) return [...hash].flat();
    hash.set(args[0] as string, args[1] as string);
    return 'OK';
  });
  return { evalFailFast, hash };
}

function loop(redis = sharedRedis(), replies: Reply[] = []) {
  const create = vi.fn().mockResolvedValue({ id: 'row' });
  const origin = { id: 'origin-1', role: 'USER', content: 'List the files.', metadata: {} };
  const callProvider = vi.fn();
  for (const next of replies) {
    callProvider.mockResolvedValueOnce({
      provider: 'OPENAI',
      model: 'gpt-4o',
      latencyMs: 1,
      ...next,
    });
  }
  const store = {
    appendModelOutput: vi.fn().mockResolvedValue(undefined),
    terminalize: vi.fn().mockResolvedValue(undefined),
    claimRouted: vi.fn().mockResolvedValue({ claimed: true, claimId: 'claim-1' }),
    markProviderDispatched: vi.fn(),
    resolveMessageBinding: vi.fn().mockResolvedValue(binding),
    admitInvocation: vi.fn(),
  };
  const manager = new RuntimeV2LoopManager(
    {
      create,
      findRecentByThreadId: vi.fn().mockResolvedValue([origin]),
      findById: vi.fn().mockResolvedValue(origin),
    } as never,
    { findById: vi.fn().mockResolvedValue({ id: 'thread-1', userId: 'owner-1' }) } as never,
    store as never,
    {
      build: vi.fn().mockResolvedValue({ context: { systemPrompt: 'base', threadMessages: [] } }),
    } as never,
    { callProvider } as never,
    { assertRoutedAgentModel: vi.fn() } as never,
    undefined,
    undefined,
    undefined,
    new RuntimeV2StepUsageStore(redis as never),
  );
  const answers = (): Array<Record<string, unknown>> =>
    create.mock.calls
      .map(([data]) => data as Record<string, unknown>)
      .filter((data) => data['role'] === 'ASSISTANT');
  return { manager, callProvider, redis, answers, store };
}

const routed = {
  messageId: 'origin-1',
  threadId: 'thread-1',
  selectedProvider: 'OPENAI',
  selectedModel: 'gpt-4o',
  routingMode: 'MANUAL_MODEL',
} as never;

describe('RuntimeV2LoopManager run totals', () => {
  it('stores the totals of every step of a run on its final answer (continuation)', async () => {
    const { manager, answers, redis } = loop(undefined, [reply(answer, 12_000, 40, 9_000)]);
    // Two steps already taken by earlier turns, on other replicas.
    redis.hash.set('first:1', '[70000,300,0]');
    redis.hash.set('result-0:1', '[80000,200,60000]');

    await manager.continueAfterResult(binding, result('result-1'));

    const [stored] = answers();
    expect(stored).toMatchObject({ inputTokens: 12_000, outputTokens: 40 });
    expect(stored?.['metadata']).toEqual({
      runtimeV2: {
        runId: 'run-1',
        generation: 'generation-1',
        runTotals: { steps: 3, inputTokens: 162_000, outputTokens: 540, cachedInputTokens: 69_000 },
      },
    });
  });

  it('counts a repair turn as a step of its own', async () => {
    const { manager, answers } = loop(undefined, [
      reply(wrongTool, 5_000, 20),
      reply(answer, 5_500, 30),
    ]);

    await manager.continueAfterResult(binding, result('result-1'));

    expect(answers()[0]?.['metadata']).toMatchObject({
      runtimeV2: { runTotals: { steps: 2, inputTokens: 10_500, outputTokens: 50 } },
    });
  });

  it('stores the totals on the final answer of the first turn too', async () => {
    const { manager, answers } = loop(undefined, [
      reply(wrongTool, 4_000, 10),
      reply(answer, 4_200, 30),
    ]);

    await manager.tryHandleRouted(routed);

    expect(answers()[0]?.['metadata']).toMatchObject({
      runtimeV2: { runTotals: { steps: 2, inputTokens: 8_200, outputTokens: 40 } },
    });
  });

  it('gives the same totals when the same result is delivered again', async () => {
    const redis = sharedRedis();
    redis.hash.set('first:1', '[70000,300,0]');
    const one = loop(redis, [reply(answer, 12_000, 40)]);
    await one.manager.continueAfterResult(binding, result('result-1'));
    const another = loop(redis, [reply(answer, 12_000, 40)]);
    await another.manager.continueAfterResult(binding, result('result-1'));

    expect(another.answers()[0]?.['metadata']).toEqual(one.answers()[0]?.['metadata']);
    expect(redis.hash.size).toBe(2);
  });

  it('adds nothing to the answer of a one-step run', async () => {
    const { manager, answers } = loop(undefined, [reply(answer, 4_000, 30)]);

    await manager.tryHandleRouted(routed);

    expect(answers()[0]?.['metadata']).toEqual({
      runtimeV2: { runId: 'run-1', generation: 'generation-1' },
    });
    expect(answers()[0]).toMatchObject({ inputTokens: 4_000, outputTokens: 30 });
  });

  it('still stores the answer, without totals, when the step record cannot be read', async () => {
    const redis = sharedRedis();
    const { manager, answers } = loop(redis, [reply(answer, 12_000, 40)]);
    redis.evalFailFast.mockRejectedValue(new Error('redis down'));

    await manager.continueAfterResult(binding, result('result-1'));

    expect(answers()[0]?.['metadata']).toEqual({
      runtimeV2: { runId: 'run-1', generation: 'generation-1' },
    });
  });

  it('never fails a paid call because its step could not be recorded', async () => {
    const redis = sharedRedis();
    redis.evalFailFast.mockRejectedValueOnce(new Error('redis down'));
    const { manager, answers } = loop(redis, [reply(answer, 12_000, 40)]);

    await expect(manager.continueAfterResult(binding, result('result-1'))).resolves.toBeUndefined();
    expect(answers()).toHaveLength(1);
  });
});
