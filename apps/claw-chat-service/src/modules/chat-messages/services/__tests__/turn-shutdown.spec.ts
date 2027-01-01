import { Test } from '@nestjs/testing';
import { DeferDeliveryError, RabbitMQService } from '@claw/shared-rabbitmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { TURN_SHUTDOWN_GRACE_MS } from '../../constants/turn-shutdown.constants';
import { TURN_RUN_LEASE_MS } from '../../constants/turn-run.constants';
import { TurnShutdownManager } from '../../managers/turn-shutdown.manager';
import { RuntimeV2LoopManager } from '../../managers/runtime-v2-loop.manager';
import { ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { TurnChargeRepository } from '../../repositories/turn-charge.repository';
import { TurnRunStore } from '../../repositories/turn-run.store';
import type { MessageRoutedData } from '../../types/execution.types';
import type { TurnChargeClaim } from '../../types/turn-charge.types';
import { assertTurnMayStartGeneration } from '../../utilities/turn-charge.utility';
import { RUN_INTERRUPTED_MESSAGE } from '../../constants/background-run.constants';
import { ChatMessagesService } from '../chat-messages.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/**
 * A restart while an answer is being written. Two replicas share what production shares: the claim
 * table, the lease and the stored answers. Everything of the turn itself is replaced by one step that
 * asks for the generation slot the way the model chokepoint does.
 */
const routed: MessageRoutedData = {
  messageId: 'msg-1',
  threadId: 'thread-1',
  selectedProvider: 'GEMINI',
  selectedModel: 'gemini-2.5-flash',
  routingMode: 'AUTO',
  timestamp: '2026-12-10T10:00:00.000Z',
};

function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

/** What the replicas share. */
const claimed = new Map<string, string>();
let replies: Array<{ sourceMessageId: string; createdAt: Date; content: string }>;
const leases = new Map<string, { owner: number; expiresAt: number }>();
let nextOwner = 0;

const keyOf = (row: { turnKey: string; slot: string }): string => `${row.turnKey}|${row.slot}`;
const prisma = {
  turnCharge: {
    createMany: async ({ data }: { data: TurnChargeClaim[] }) => {
      const fresh = data.filter((row) => !claimed.has(keyOf(row)));
      for (const row of fresh) claimed.set(keyOf(row), row.runId);
      return { count: fresh.length };
    },
    findUnique: async ({ where }: { where: TurnChargeClaim }) => {
      const runId = claimed.get(keyOf(where));
      return runId === undefined ? null : { runId };
    },
  },
};

/** The lease of TurnRunStore: taken while a live holder renews it, free once it ended or ran out. */
const sharedRuns = {
  begin: async (turnKey: string) => {
    const held = leases.get(turnKey);
    if (held !== undefined && held.expiresAt > Date.now()) return null;
    nextOwner += 1;
    const owner = nextOwner;
    leases.set(turnKey, { owner, expiresAt: Date.now() + TURN_RUN_LEASE_MS });
    return async () => {
      if (leases.get(turnKey)?.owner === owner) leases.delete(turnKey);
    };
  },
};

type Replica = {
  service: ChatMessagesService;
  shutdown: TurnShutdownManager;
  stopConsuming: ReturnType<typeof vi.fn>;
  failures: string[];
  /** Settles what the turn waits on: routing or the model. */
  steps: { generation: Array<() => void>; failWith: Array<(error: Error) => void> };
  receive: (event?: MessageRoutedData) => Promise<void>;
};

async function startReplica(
  behaviour: 'asks-generation-first' | 'routes-first' = 'asks-generation-first',
): Promise<Replica> {
  const stopConsuming = vi.fn(async () => {});
  const failures: string[] = [];
  const moduleReference = await Test.createTestingModule({
    providers: [
      ChatMessagesService,
      TurnChargeRepository,
      TurnShutdownManager,
      { provide: PrismaService, useValue: prismaDouble(prisma) },
      { provide: TurnRunStore, useValue: sharedRuns },
      {
        provide: ChatMessagesRepository,
        useValue: {
          hasAnswerSince: async (_thread: string, source: string, since: Date) =>
            replies.some((reply) => reply.sourceMessageId === source && reply.createdAt >= since),
        },
      },
      { provide: RuntimeV2LoopManager, useValue: { tryHandleRouted: vi.fn(async () => false) } },
      {
        provide: RabbitMQService,
        useValue: new Proxy(
          {},
          {
            get: (_target, property) => {
              if (property === 'then') return undefined;
              return property === 'stopConsuming'
                ? stopConsuming
                : vi.fn().mockResolvedValue(undefined);
            },
          },
        ),
      },
    ],
  })
    .useMocker(() => inertDouble())
    .compile();
  const service = moduleReference.get(ChatMessagesService);
  const shutdown = moduleReference.get(TurnShutdownManager);
  const steps: Replica['steps'] = { generation: [], failWith: [] };

  vi.spyOn(
    service as unknown as { handleMessageRoutedFailure: () => Promise<void> },
    'handleMessageRoutedFailure',
  ).mockImplementation(async (...args: unknown[]) => {
    const error = args[0] as Error;
    failures.push(error.message);
    replies.push({
      sourceMessageId: routed.messageId,
      createdAt: new Date(Date.parse(routed.timestamp) + 5_000),
      content: error.message,
    });
  });
  // The step that stands for everything the turn does: routing helpers, then the model call.
  vi.spyOn(
    service as unknown as { answerRoutedMessage: () => Promise<void> },
    'answerRoutedMessage',
  ).mockImplementation(async () => {
    if (behaviour === 'asks-generation-first') {
      await assertTurnMayStartGeneration();
    }
    await new Promise<void>((resolve, reject) => {
      steps.generation.push(resolve);
      steps.failWith.push(reject);
    });
    if (behaviour === 'routes-first') {
      await assertTurnMayStartGeneration();
    }
    replies.push({
      sourceMessageId: routed.messageId,
      createdAt: new Date(Date.parse(routed.timestamp) + 5_000),
      content: 'the answer',
    });
  });

  return {
    service,
    shutdown,
    stopConsuming,
    failures,
    steps,
    receive: (event = routed) =>
      (service as unknown as { onMessageRouted: (data: unknown) => Promise<void> }).onMessageRouted(
        event,
      ),
  };
}

describe('an answer being written when the replica is told to stop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    claimed.clear();
    leases.clear();
    replies = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const answersStored = (): string[] =>
    replies.filter((reply) => reply.content === 'the answer').map((reply) => reply.content);
  const noticesStored = (): string[] =>
    replies.filter((reply) => reply.content === RUN_INTERRUPTED_MESSAGE).map((r) => r.content);

  it('generation started: the replica that takes the message stores the interrupted notice, once', async () => {
    const first = await startReplica();
    const second = await startReplica();
    const delivery = first.receive();
    await vi.advanceTimersByTimeAsync(0);

    const stopping = first.shutdown.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(TURN_SHUTDOWN_GRACE_MS);
    await stopping;
    // Its connections close: the model call fails. The message must stay with the broker.
    first.steps.failWith[0]?.(new Error('Connection is closed'));
    await expect(delivery).rejects.toBeInstanceOf(DeferDeliveryError);
    expect(first.failures).toEqual([]);

    // The broker hands it to the other replica, which takes the lease the first one freed.
    await second.receive();

    expect(second.failures).toEqual([RUN_INTERRUPTED_MESSAGE]);
    expect(noticesStored()).toHaveLength(1);
    expect(answersStored()).toHaveLength(0);
    // Only the first run ever claimed the generation: nothing is generated, so nothing is charged, twice.
    expect([...claimed.keys()].filter((key) => key.endsWith('|generation'))).toHaveLength(1);
  });

  it('generation not started: another replica answers it from the start, once', async () => {
    const first = await startReplica('routes-first');
    const second = await startReplica('routes-first');
    const delivery = first.receive();
    await vi.advanceTimersByTimeAsync(0);

    const stopping = first.shutdown.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(TURN_SHUTDOWN_GRACE_MS);
    await stopping;
    // Routing ends after the grace time: this replica must not start the model now.
    first.steps.generation[0]?.();
    await expect(delivery).rejects.toBeInstanceOf(DeferDeliveryError);
    expect(first.failures).toEqual([]);
    expect([...claimed.keys()]).toEqual([]);

    const redelivery = second.receive();
    await vi.advanceTimersByTimeAsync(0);
    second.steps.generation[0]?.();
    await redelivery;

    expect(answersStored()).toHaveLength(1);
    expect(noticesStored()).toHaveLength(0);
    expect(second.failures).toEqual([]);
    expect([...claimed.keys()].filter((key) => key.endsWith('|generation'))).toHaveLength(1);
  });

  it('an error thrown by the connections closing is not swallowed and acked', async () => {
    const replica = await startReplica();
    const delivery = replica.receive();
    await vi.advanceTimersByTimeAsync(0);
    const stopping = replica.shutdown.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(TURN_SHUTDOWN_GRACE_MS);
    await stopping;

    replica.steps.failWith[0]?.(new Error("Can't reach database server"));

    await expect(delivery).rejects.toBeInstanceOf(DeferDeliveryError);
    // No reply of its own either: the turn is not over, another replica ends it.
    expect(replica.failures).toEqual([]);
    expect(replies).toEqual([]);
  });

  it('an ordinary provider error outside a shutdown is still reported and acked', async () => {
    const replica = await startReplica();
    const delivery = replica.receive();
    await vi.advanceTimersByTimeAsync(0);

    replica.steps.failWith[0]?.(new Error('provider returned 500'));

    await expect(delivery).resolves.toBeUndefined();
    expect(replica.failures).toEqual(['provider returned 500']);
  });

  it('a turn that finishes within the grace time answers normally and is acked', async () => {
    const replica = await startReplica();
    const delivery = replica.receive();
    await vi.advanceTimersByTimeAsync(0);
    const stopping = replica.shutdown.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(3_000);

    replica.steps.generation[0]?.();
    await expect(delivery).resolves.toBeUndefined();
    await stopping;

    expect(answersStored()).toHaveLength(1);
    expect(replica.failures).toEqual([]);
    expect(replica.stopConsuming).toHaveBeenCalledTimes(1);
  });

  it('a delivery that still arrives after the stop began is handed back unread', async () => {
    const replica = await startReplica();
    await replica.shutdown.onModuleDestroy();

    await expect(replica.receive()).rejects.toBeInstanceOf(DeferDeliveryError);

    expect(replica.steps.generation).toHaveLength(0);
    expect(claimed.size).toBe(0);
  });

  it('a hard kill (no hook runs): the lease runs out, then another replica reports it, once', async () => {
    const dying = await startReplica();
    const survivor = await startReplica();
    void dying.receive();
    await vi.advanceTimersByTimeAsync(0);
    // SIGKILL: no shutdown hook, no release, no ack. The broker gives the message to the survivor.
    const redelivery = survivor.receive();
    await vi.advanceTimersByTimeAsync(TURN_RUN_LEASE_MS - 1_000);
    expect(noticesStored()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(2_000 + 2_000);
    await redelivery;

    expect(noticesStored()).toHaveLength(1);
    expect(answersStored()).toHaveLength(0);
  });

  it('a delivery waiting on a dead run is handed back at once when the stop begins', async () => {
    const dying = await startReplica();
    const waiting = await startReplica();
    void dying.receive();
    await vi.advanceTimersByTimeAsync(0);
    // Asserted from the start: the hand-back rejects while the stop is still being awaited.
    const handedBack = expect(waiting.receive()).rejects.toBeInstanceOf(DeferDeliveryError);
    await vi.advanceTimersByTimeAsync(0);

    const stopping = waiting.shutdown.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(2_000);
    await stopping;

    await handedBack;
    expect(waiting.failures).toEqual([]);
  });
});
