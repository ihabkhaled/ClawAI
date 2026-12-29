import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import {
  LONG_OUTPUT_CONTINUE_NOTE,
  LONG_OUTPUT_MAX_ROUNDS,
} from '../../constants/long-input.constants';
import type { RuntimeResultDto } from '../../dto/runtime-v2.dto';
import type { AssembledContext } from '../../types/context.types';
import type { LlmResponse } from '../../types/execution.types';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

// A final answer cut by the output limit is continued until it ends (ADR-231), then published once and joined.

const definition = {
  schemaVersion: '2.0' as const,
  name: 'workspace.files',
  version: '2.0.0',
  description: 'Bounded workspace discovery.',
  operations: ['list'],
  riskClasses: ['inspect' as const],
  targetIds: ['target:workspace'],
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

const binding: RuntimeV2BoundInput = {
  ownerId: 'owner-1',
  threadId: 'thread-1',
  messageId: 'origin-1',
  clientRequestId: 'client-1',
  startIdempotencyKey: 'start-1',
  runId: 'run-0001',
  generation: 'generation-1',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: `sha256:${'b'.repeat(64)}`,
  toolDefinitions: [definition],
  provider: 'OPENAI',
  model: 'gpt-4o',
  claimId: 'claim-1',
  ttlSeconds: 900,
};

function command(): RuntimeResultDto {
  return {
    generation: 'generation-1',
    idempotencyKey: 'result-key-1',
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
      continuation: { action: 'continue', nextTurnId: 'turn-0002' },
    },
  };
}

function reply(content: string, finishReason: string): LlmResponse {
  return {
    content,
    provider: 'OPENAI',
    model: 'gpt-4o',
    inputTokens: 10,
    outputTokens: 5,
    latencyMs: 2,
    usedFallback: false,
    finishReason,
  };
}

async function run(turns: (LlmResponse | Error)[]) {
  const store = {
    appendNarration: vi.fn().mockResolvedValue(undefined),
    appendModelOutput: vi.fn().mockResolvedValue(undefined),
    appendUsage: vi.fn().mockResolvedValue(undefined),
    admitInvocation: vi.fn().mockResolvedValue({ status: 'admitted' }),
    terminalize: vi.fn().mockResolvedValue(undefined),
  };
  const messages = {
    create: vi.fn().mockResolvedValue({ id: 'row' }),
    findRecentByThreadId: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(null),
  };
  const callProvider = vi.fn();
  for (const turn of turns) {
    if (turn instanceof Error) callProvider.mockRejectedValueOnce(turn);
    else callProvider.mockResolvedValueOnce(turn);
  }
  const execution = { callProvider, execute: vi.fn() };
  const manager = new RuntimeV2LoopManager(
    messages as never,
    { findById: vi.fn().mockResolvedValue({ userId: 'owner-1' }) } as never,
    store as never,
    {
      build: vi.fn().mockResolvedValue({
        context: {
          systemPrompt: 'base',
          threadMessages: [{ id: 'm1', role: 'USER', content: 'go', metadata: null }],
        },
      }),
    } as never,
    execution as never,
    {} as never,
  );
  await manager.continueAfterResult(binding, command());
  return { store, callProvider, messages };
}

describe('RuntimeV2LoopManager cut final answer', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    } as never);
  });

  it('continues an answer cut by the limit and publishes the whole answer once', async () => {
    const { store, callProvider } = await run([
      reply('first part ', 'length'),
      reply('second part.', 'stop'),
    ]);

    expect(callProvider).toHaveBeenCalledTimes(2);
    const continued = callProvider.mock.calls[1]?.[2] as AssembledContext;
    expect(continued.threadMessages.at(-2)).toMatchObject({
      role: 'ASSISTANT',
      content: 'first part ',
    });
    expect(continued.threadMessages.at(-1)).toMatchObject({
      role: 'USER',
      content: LONG_OUTPUT_CONTINUE_NOTE,
    });
    expect(store.appendModelOutput).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'first part second part.' }),
    );
    expect(store.appendModelOutput).toHaveBeenCalledTimes(1);
    expect(store.terminalize).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed' }),
    );
  });

  it('publishes a whole answer in one piece without asking again', async () => {
    const { store, callProvider, messages } = await run([reply('all of it.', 'stop')]);

    expect(callProvider).toHaveBeenCalledTimes(1);
    expect(store.appendModelOutput).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'all of it.' }),
    );
    expect(messages.create).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'all of it.' }),
    );
    const stored = messages.create.mock.calls.at(-1)?.[0] as { metadata?: Record<string, unknown> };
    expect(stored.metadata?.truncatedAtContextLimit).toBeUndefined();
  });

  it('stops at the last round and stores the part it has, flagged as cut', async () => {
    const turns = Array.from({ length: 1 + LONG_OUTPUT_MAX_ROUNDS }, () =>
      reply('more ', 'length'),
    );
    const { store, callProvider, messages } = await run(turns);

    expect(callProvider).toHaveBeenCalledTimes(1 + LONG_OUTPUT_MAX_ROUNDS);
    expect(store.appendModelOutput).toHaveBeenCalledTimes(1);
    expect(store.appendModelOutput).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'more '.repeat(1 + LONG_OUTPUT_MAX_ROUNDS) }),
    );
    const stored = messages.create.mock.calls.at(-1)?.[0] as { metadata?: Record<string, unknown> };
    expect(stored.metadata?.truncatedAtContextLimit).toBe(true);
    expect(store.terminalize).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed' }),
    );
  });

  it('keeps the partial answer when the continuation call fails', async () => {
    const { store, callProvider, messages } = await run([
      reply('first part ', 'length'),
      new Error('provider down'),
    ]);

    expect(callProvider).toHaveBeenCalledTimes(2);
    expect(store.appendModelOutput).toHaveBeenCalledTimes(1);
    expect(store.appendModelOutput).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'first part ' }),
    );
    const stored = messages.create.mock.calls.at(-1)?.[0] as { metadata?: Record<string, unknown> };
    expect(stored.metadata?.truncatedAtContextLimit).toBe(true);
    expect(store.terminalize).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed' }),
    );
  });

  it('keeps the cut flag when a later round says nothing', async () => {
    const { store, messages } = await run([reply('first part ', 'length'), reply('  ', 'stop')]);

    expect(store.appendModelOutput).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'first part ' }),
    );
    const stored = messages.create.mock.calls.at(-1)?.[0] as { metadata?: Record<string, unknown> };
    expect(stored.metadata?.truncatedAtContextLimit).toBe(true);
  });

  it('stores the last input count and the summed output count, one usage report per call', async () => {
    const { store, messages } = await run([
      reply('first part ', 'length'),
      { ...reply('second part.', 'stop'), inputTokens: 30, paygClamped: true },
    ]);

    expect(messages.create).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 30, outputTokens: 10 }),
    );
    expect(store.appendUsage).toHaveBeenCalledTimes(2);
  });
});
