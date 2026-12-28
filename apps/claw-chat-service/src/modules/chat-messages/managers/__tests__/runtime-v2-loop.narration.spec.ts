import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import type { RuntimeResultDto } from '../../dto/runtime-v2.dto';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

// The prose a model sends together with a tool request reaches the journal; the request alone adds nothing.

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
const request =
  '{"kind":"tool","toolName":"workspace.files","toolVersion":"2.0.0","operation":"list","arguments":{},"targetId":"target:workspace"}';
const nativeCall = {
  id: 'call-1',
  toolName: 'workspace.files',
  toolVersion: '2.0.0',
  operation: 'list',
  arguments: {},
  targetId: 'target:workspace',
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

async function run(reply: { content: string; toolCalls?: unknown[] }) {
  const store = {
    appendNarration: vi.fn().mockResolvedValue(undefined),
    admitInvocation: vi.fn().mockResolvedValue({ status: 'admitted' }),
    terminalize: vi.fn().mockResolvedValue(undefined),
  };
  const messages = {
    create: vi.fn().mockResolvedValue({ id: 'row' }),
    findRecentByThreadId: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(null),
  };
  const manager = new RuntimeV2LoopManager(
    messages as never,
    { findById: vi.fn().mockResolvedValue({ userId: 'owner-1' }) } as never,
    store as never,
    { build: vi.fn().mockResolvedValue({ context: { systemPrompt: 'base' } }) } as never,
    {
      callProvider: vi
        .fn()
        .mockResolvedValue({ ...reply, provider: 'OPENAI', model: 'gpt-4o', latencyMs: 1 }),
    } as never,
    {} as never,
  );
  await manager.continueAfterResult(binding, command());
  return store;
}

describe('RuntimeV2LoopManager narration beside a tool call', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    } as never);
  });

  it.each([
    ['a native call', { content: 'Listing the folder first.', toolCalls: [nativeCall] }],
    ['a written request', { content: `Listing the folder first.\n${request}` }],
  ])('publishes the prose sent with %s, before the request', async (_name, reply) => {
    const store = await run(reply);

    expect(store.appendNarration).toHaveBeenCalledWith(
      expect.objectContaining({ claimId: 'claim-1', text: 'Listing the folder first.' }),
    );
    expect(store.appendNarration.mock.invocationCallOrder[0]).toBeLessThan(
      store.admitInvocation.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each([
    ['a native call', { content: '', toolCalls: [nativeCall] }],
    ['a written request', { content: request }],
  ])('publishes nothing for %s with no prose', async (_name, reply) => {
    const store = await run(reply);

    expect(store.appendNarration).not.toHaveBeenCalled();
    expect(store.admitInvocation).toHaveBeenCalledTimes(1);
  });
});
