import { describe, expect, it } from 'vitest';

import type { RuntimeStartDto } from '../../dto/runtime-v2.dto';
import { runtimeV2Sha256 } from '../../utilities/runtime-v2-identity.utility';
import { RuntimeV2Store } from '../runtime-v2.store';
import { RuntimeV2RedisStateMachine } from './runtime-v2-redis-state-machine.fake';

// A read-only run with no tool is stored, bound and claimed like any run, and nothing can be admitted on it.

const request: RuntimeStartDto = {
  schemaVersion: '2.0',
  threadId: 'runtime_thread_00001',
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'What does this mean?',
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: runtimeV2Sha256(JSON.stringify([])),
  toolDefinitions: [],
  readOnly: true,
  provider: 'OLLAMA',
  model: 'qwen3:1.7b',
  epochs: { account: 1, workspace: 2, target: 3, policy: 4 },
  budget: {
    maxModelTurns: 4,
    maxToolCalls: 4,
    maxToolRounds: 2,
    maxRepairAttempts: 1,
    maxRuntimeMs: 60_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 32_768,
  },
};

describe('RuntimeV2Store with an empty catalog', () => {
  it('binds the routed message to a run with no tool', async () => {
    const store = new RuntimeV2Store(new RuntimeV2RedisStateMachine() as never);
    const ack = await store.start({
      ownerId: 'runtime_owner_000001',
      messageId: 'msg_runtime_0000001',
      request,
      ttlSeconds: 900,
    });

    const binding = await store.resolveMessageBinding({
      messageId: 'msg_runtime_0000001',
      threadId: request.threadId,
      provider: request.provider,
      model: request.model,
      ttlSeconds: 900,
    });

    expect(binding.runId).toBe(ack.runId);
    expect(binding.toolDefinitions).toEqual([]);
  });

  const writeTool: RuntimeStartDto['toolDefinitions'][number] = {
    schemaVersion: '2.0',
    name: 'workspace.files',
    version: '1.0.0',
    description: 'Change files.',
    operations: ['update'],
    riskClasses: ['workspace-write'],
    targetIds: ['target:workspace'],
    inputSchema: { type: 'object', properties: {} },
  };

  // The same start again, on any copy, can never widen what the run was admitted with.
  it.each([
    ['drops read-only', { readOnly: undefined }],
    [
      'adds a write tool',
      {
        readOnly: undefined,
        toolDefinitions: [writeTool],
        toolCatalogHash: runtimeV2Sha256(JSON.stringify([writeTool])),
      },
    ],
  ])('refuses a second start with the same id that %s', async (_what, change) => {
    const store = new RuntimeV2Store(new RuntimeV2RedisStateMachine() as never);
    const start = (body: RuntimeStartDto): Promise<unknown> =>
      store.start({
        ownerId: 'runtime_owner_000001',
        messageId: 'msg_runtime_0000001',
        request: body,
        ttlSeconds: 900,
      });
    await start(request);

    await expect(start({ ...request, ...change } as RuntimeStartDto)).rejects.toBeDefined();

    const binding = await store.resolveMessageBinding({
      messageId: 'msg_runtime_0000001',
      threadId: request.threadId,
      provider: request.provider,
      model: request.model,
      ttlSeconds: 900,
    });
    expect(binding.toolDefinitions).toEqual([]);
  });
});
