import { PlanModelAccessMode } from '@claw/shared-types';
import { vi } from 'vitest';

import type { RuntimeStartDto } from '../../dto/runtime-v2.dto';
import { RuntimeV2RedisStateMachine } from '../../repositories/__tests__/runtime-v2-redis-state-machine.fake';
import { RuntimeV2Store } from '../../repositories/runtime-v2.store';
import { runtimeV2Sha256 } from '../../utilities/runtime-v2-identity.utility';
import { RuntimeV2RunService } from '../runtime-v2-run.service';

/**
 * A retried agent start, end to end through the real run service and the real store over the Redis state machine.
 * The older service specs mock the store, which is how a retry answering 409 went unseen: the service proposes a new
 * random message id on every attempt and the store hashed it into the start fingerprint.
 */
const OWNER = 'runtime_owner_000001';
const THREAD = 'runtime_thread_00001';
const TOOLS = [
  {
    schemaVersion: '2.0' as const,
    name: 'workspace.read',
    version: '1.0.0',
    description: 'Read a bounded fixture.',
    operations: ['read'],
    riskClasses: ['inspect' as const],
    targetIds: ['runtime_target_00001'],
    inputSchema: { type: 'object', additionalProperties: false },
  },
];

const startRequest = (overrides: Partial<RuntimeStartDto> = {}): RuntimeStartDto => ({
  schemaVersion: '2.0',
  threadId: THREAD,
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'List the files.',
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: runtimeV2Sha256(JSON.stringify(TOOLS)),
  toolDefinitions: TOOLS,
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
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
  ...overrides,
});

type StoredMessage = { id: string; metadata: unknown };

function arrange() {
  const rows = new Map<string, StoredMessage>();
  const messages = {
    createUserMessageWithinDailyLimit: vi.fn(async (_owner: string, row: StoredMessage) => {
      rows.set(row.id, { id: row.id, metadata: row.metadata });
      return row;
    }),
    findById: vi.fn(async (id: string) => rows.get(id) ?? null),
    updateMetadata: vi.fn(async (id: string, metadata: unknown) => {
      rows.set(id, { id, metadata });
    }),
    deleteById: vi.fn(async (id: string) => {
      rows.delete(id);
    }),
  };
  const access = {
    entitlementsFor: vi.fn(async () => ({
      userId: OWNER,
      isAdmin: false,
      plan: { id: 'p1', limits: { messagesPerDay: 20 } },
      modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
      allowedCostClasses: [],
      allowedModels: [],
    })),
    reserveStart: vi.fn(async () => ({})),
    releaseStart: vi.fn(async () => {}),
  };
  const rabbit = { publishConfirmed: vi.fn(async () => {}) };
  const zeroRetention = { markRuntimeRun: vi.fn(async () => {}) };
  const machine = new RuntimeV2RedisStateMachine();
  const service = new RuntimeV2RunService(
    { findById: vi.fn(async () => ({ id: THREAD, userId: OWNER })) } as never,
    messages as never,
    access as never,
    new RuntimeV2Store(machine),
    rabbit as never,
    zeroRetention as never,
  );
  return { access, messages, rabbit, rows, service, zeroRetention };
}

describe('a retried Runtime V2 start', () => {
  it('replays the first answer and stores, publishes and marks nothing a second time', async () => {
    const run = arrange();

    const first = await run.service.start(OWNER, startRequest(), true);
    const retried = await run.service.start(OWNER, startRequest(), true);

    expect(retried).toEqual({ ...first, replayed: true });
    // The daily message limit insert is what counts a message: exactly one.
    expect(run.messages.createUserMessageWithinDailyLimit).toHaveBeenCalledTimes(1);
    expect([...run.rows.keys()]).toEqual([first.messageId]);
    expect(run.rabbit.publishConfirmed).toHaveBeenCalledTimes(1);
    expect(run.zeroRetention.markRuntimeRun).toHaveBeenCalledTimes(1);
    expect(run.access.releaseStart).not.toHaveBeenCalled();
  });

  it('finishes a publication that never landed, for the first message and once', async () => {
    const run = arrange();
    const first = await run.service.start(OWNER, startRequest());
    const row = run.rows.get(first.messageId);
    const metadata = row?.metadata as { runtimeV2: Record<string, string> };
    run.rows.set(first.messageId, {
      id: first.messageId,
      metadata: { runtimeV2: { ...metadata.runtimeV2, publicationState: 'pending' } },
    });
    run.rabbit.publishConfirmed.mockClear();

    const retried = await run.service.start(OWNER, startRequest());
    await run.service.start(OWNER, startRequest());

    expect(retried.messageId).toBe(first.messageId);
    expect(run.rabbit.publishConfirmed).toHaveBeenCalledTimes(1);
    expect(run.rabbit.publishConfirmed.mock.calls[0]).toEqual([
      expect.anything(),
      expect.objectContaining({ messageId: first.messageId }),
    ]);
    expect(run.messages.createUserMessageWithinDailyLimit).toHaveBeenCalledTimes(1);
  });

  it('refuses the same key with different input and leaves the first run as it was', async () => {
    const run = arrange();
    await run.service.start(OWNER, startRequest());

    await expect(
      run.service.start(OWNER, startRequest({ prompt: 'Delete the files.' })),
    ).rejects.toMatchObject({ code: 'RUNTIME_REPLAY_CONFLICT' });

    expect(run.messages.createUserMessageWithinDailyLimit).toHaveBeenCalledTimes(1);
    expect(run.rabbit.publishConfirmed).toHaveBeenCalledTimes(1);
    await expect(run.service.start(OWNER, startRequest())).resolves.toMatchObject({
      replayed: true,
    });
  });

  it('gives two attempts sent at once one run and one counted message', async () => {
    const run = arrange();

    const outcomes = await Promise.allSettled([
      run.service.start(OWNER, startRequest()),
      run.service.start(OWNER, startRequest()),
    ]);

    const answered = outcomes.flatMap((outcome) =>
      outcome.status === 'fulfilled' ? [outcome.value] : [],
    );
    // The second may arrive before the first stored its message: it is told to retry, never a second run.
    expect(new Set(answered.map((ack) => ack.runId)).size).toBe(1);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') {
        expect(outcome.reason).toMatchObject({ code: 'RUNTIME_START_INCOMPLETE' });
      }
    }
    expect(run.messages.createUserMessageWithinDailyLimit).toHaveBeenCalledTimes(1);
  });
});
