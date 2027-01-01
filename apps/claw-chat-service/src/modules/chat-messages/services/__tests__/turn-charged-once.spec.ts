import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ChatExecutionManager } from '../../managers/chat-execution.manager';
import { RuntimeV2LoopManager } from '../../managers/runtime-v2-loop.manager';
import { ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { TurnChargeRepository } from '../../repositories/turn-charge.repository';
import type { MessageRoutedData } from '../../types/execution.types';
import { MediaKind } from '../../enums/media-kind.enum';
import type { TurnChargeClaim } from '../../types/turn-charge.types';
import { startMedia } from '../../utilities/media-gateway.utility';
import {
  mayStartTurnGeneration,
  runAsChargedTurn,
  TurnAbandonedError,
} from '../../utilities/turn-charge.utility';
import { AccessControlService } from '../access-control.service';
import { ChatMessagesService } from '../chat-messages.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/**
 * A restart after the model was paid for but before the answer was stored delivers `message.routed`
 * again. The turn is answered again; it must not be charged again.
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

/** The claim table: its primary key is (turnKey, slot). */
const claimed = new Map<string, string>();
const keyOf = (row: { turnKey: string; slot: string }): string => `${row.turnKey}|${row.slot}`;
const createMany = vi.fn(async ({ data }: { data: TurnChargeClaim[] }) => {
  const fresh = data.filter((row) => !claimed.has(keyOf(row)));
  for (const row of fresh) claimed.set(keyOf(row), row.runId);
  return { count: fresh.length };
});
const prisma = {
  turnCharge: {
    createMany,
    findUnique: async ({ where }: { where: TurnChargeClaim }) => {
      const runId = claimed.get(keyOf(where));
      return runId === undefined ? null : { runId };
    },
  },
};

describe('a turn that is run again after a restart', () => {
  const finalize = vi.fn(async () => ({ settled: true }));
  const release = vi.fn(async () => {});
  const finalizeQuota = vi.fn(async () => {});
  const billing = Object.assign(Object.create(AccessControlService.prototype), {
    payg: { finalize, release },
    adapter: { finalizeQuota },
    logger: new Logger('test'),
  }) as AccessControlService;
  let service: ChatMessagesService;
  let charges: TurnChargeRepository;

  beforeEach(async () => {
    vi.clearAllMocks();
    claimed.clear();
    const moduleReference = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        TurnChargeRepository,
        { provide: PrismaService, useValue: prismaDouble(prisma) },
        {
          provide: ChatMessagesRepository,
          // Nothing was stored: the process died first.
          useValue: { hasAnswerSince: vi.fn(async () => false) },
        },
        {
          provide: RuntimeV2LoopManager,
          useValue: { tryHandleRouted: vi.fn(async () => false) },
        },
      ],
    })
      .useMocker(() => inertDouble())
      .compile();
    service = moduleReference.get(ChatMessagesService);
    charges = moduleReference.get(TurnChargeRepository);
  });

  /** One paid model call, settled the way the chokepoint settles it. */
  const paidCall = async (reservationId: string, metered = true): Promise<void> => {
    const hold = { metered, reservationId, maxOutputTokens: 100, clamped: false } as never;
    await billing.finalizeCredit(hold, {
      promptTokens: 10,
      completionTokens: 20,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
    await billing.recordUsage({
      userId: 'u1',
      planId: null,
      inputTokens: 10,
      outputTokens: 20,
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
    });
  };

  /** Each delivery makes the next number of paid calls from `perDelivery`. */
  const deliveries = (...perDelivery: number[]): void => {
    let delivery = 0;
    vi.spyOn(service, 'handleMessageRouted').mockImplementation(async () => {
      const calls = perDelivery[delivery] ?? 0;
      delivery += 1;
      for (let call = 0; call < calls; call += 1) {
        await paidCall(`hold-${String(delivery)}-${String(call)}`);
      }
    });
  };

  it('is charged once, not once per delivery', async () => {
    deliveries(1, 1, 1);

    await service['onMessageRouted'](routed);
    await service['onMessageRouted'](routed);
    await service['onMessageRouted'](routed);

    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalizeQuota).toHaveBeenCalledTimes(1);
    // The later runs give their holds back rather than leaving the money parked.
    expect(release).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: 'hold-2-0' }),
      'CANCELLED',
    );
  });

  it('is charged on the second run when the first died before paying anything', async () => {
    deliveries(0, 1);

    await service['onMessageRouted'](routed);
    await service['onMessageRouted'](routed);

    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalizeQuota).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
  });

  it('charges only the calls the first run never reached', async () => {
    // The first run paid for a helper call and died during the answer.
    deliveries(1, 2);

    await service['onMessageRouted'](routed);
    await service['onMessageRouted'](routed);

    expect(finalize).toHaveBeenCalledTimes(2);
    expect(finalizeQuota).toHaveBeenCalledTimes(2);
  });

  it('charges every call of one run', async () => {
    deliveries(3);

    await service['onMessageRouted'](routed);

    expect(finalize).toHaveBeenCalledTimes(3);
    expect(finalizeQuota).toHaveBeenCalledTimes(3);
  });

  it('charges once when two replicas run the same delivery at the same time', async () => {
    deliveries(1, 1);

    await Promise.all([service['onMessageRouted'](routed), service['onMessageRouted'](routed)]);

    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalizeQuota).toHaveBeenCalledTimes(1);
  });

  it('charges a regenerate: a newer routed event for the same message', async () => {
    deliveries(1, 1);

    await service['onMessageRouted'](routed);
    await service['onMessageRouted']({ ...routed, timestamp: '2026-12-10T10:05:00.000Z' });

    expect(finalize).toHaveBeenCalledTimes(2);
  });

  it('bills as usual when the claim cannot be written', async () => {
    deliveries(1);
    createMany.mockRejectedValueOnce(new Error('database restarting'));

    await service['onMessageRouted'](routed);

    expect(finalize).toHaveBeenCalledTimes(1);
  });

  it('asks nothing for a call outside a routed turn', async () => {
    await paidCall('hold-a');
    await paidCall('hold-b');

    expect(finalize).toHaveBeenCalledTimes(2);
    expect(createMany).not.toHaveBeenCalled();
  });

  describe('a generation, which its own service bills', () => {
    const asRun = <T>(work: () => Promise<T>): Promise<T> =>
      runAsChargedTurn(charges, 'msg-1:t1', work);

    it('may be started many times by the run that started the first', async () => {
      await asRun(async () => {
        expect(await mayStartTurnGeneration()).toBe(true);
        expect(await mayStartTurnGeneration()).toBe(true);
      });
    });

    it('is not asked for again by a later run, by the media tools or the chokepoint', async () => {
      await asRun(mayStartTurnGeneration);

      await asRun(async () => {
        await expect(
          startMedia({ kind: MediaKind.IMAGE, prompt: 'p', provider: 'x', userId: 'u1' } as never),
        ).resolves.toEqual({ ok: false, reason: 'REJECTED', status: 409 });
        const chokepoint = Object.create(ChatExecutionManager.prototype) as object;
        await expect(
          (chokepoint as { reservePaygHold: (args: object) => Promise<unknown> }).reservePaygHold({
            provider: 'IMAGE_OPENAI',
            requestedMax: 1,
          }),
        ).rejects.toMatchObject({ code: 'RUN_INTERRUPTED' });
      });
    });

    it('of a turn handed back at shutdown is not reported as refused: the model would answer it', async () => {
      const live = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        waiting: false,
        generationStarted: false,
        abandoned: true,
        releaseRun: async () => {},
      };
      await expect(
        runAsChargedTurn(
          charges,
          'msg-1:t1',
          () => startMedia({ kind: MediaKind.IMAGE, prompt: 'p' } as never),
          live,
        ),
      ).rejects.toBeInstanceOf(TurnAbandonedError);
    });
  });
});
