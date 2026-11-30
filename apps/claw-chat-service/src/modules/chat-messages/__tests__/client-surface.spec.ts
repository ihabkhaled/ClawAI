import { type Mock, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EntitlementsAdapter, type PaygMeter } from '@claw/shared-entitlements';
import { ClientSurface, EventPattern, PaygSurface } from '@claw/shared-types';
import { firstValueFrom, Observable } from 'rxjs';

import { ClientSurfaceInterceptor } from '../../../app/interceptors/client-surface.interceptor';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { RuntimeV2LoopManager } from '../managers/runtime-v2-loop.manager';
import { TurnClientStore } from '../repositories/turn-client.store';
import { AccessControlService } from '../services/access-control.service';
import { ChatMessagesService } from '../services/chat-messages.service';
import { RuntimeV2CommandService } from '../services/runtime-v2-command.service';
import { currentClientKind, runWithClientSurface } from '../utilities/client-surface.utility';

/** Every dependency the test does not name answers "nothing". */
function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth:4001',
      INTER_SERVICE_AUTH_TOKEN: 'token',
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
    }),
  },
}));

/**
 * One client dimension (shared meter M2). The client is analytics only: it is
 * saved when chat accepts a turn or run, travels with the reservation, the
 * quota record and the usage event, and changes nothing else.
 */
describe('the client a turn came from', () => {
  describe('request scope', () => {
    it('is visible to everything the work starts, and gone outside it', async () => {
      const seen = await runWithClientSurface(ClientSurface.VSCODE, async () => {
        await Promise.resolve();
        return currentClientKind();
      });

      expect(seen).toBe(ClientSurface.VSCODE);
      expect(currentClientKind()).toBeUndefined();
    });

    it('reads UNKNOWN as nothing, so nothing is sent for it', () => {
      expect(
        runWithClientSurface(ClientSurface.UNKNOWN, () => currentClientKind()),
      ).toBeUndefined();
    });

    it('comes from the signed claim on the request', async () => {
      const interceptor = new ClientSurfaceInterceptor();
      const context = {
        getType: () => 'http',
        switchToHttp: () => ({ getRequest: () => ({ user: { clientSurface: 'CLI' } }) }),
      };
      const handler = {
        handle: () =>
          new Observable<unknown>((subscriber) => {
            subscriber.next(currentClientKind());
            subscriber.complete();
          }),
      };

      await expect(firstValueFrom(interceptor.intercept(context as never, handler))).resolves.toBe(
        ClientSurface.CLI,
      );
    });
  });

  describe('kept for the replica that answers', () => {
    const values = new Map<string, string>();
    const redis = {
      get: vi.fn(async (key: string) => values.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => {
        values.set(key, value);
      }),
    };
    const store = new TurnClientStore(redis);

    beforeEach(() => values.clear());

    it('saves the current client under the user message, with a lifetime', async () => {
      await runWithClientSurface(ClientSurface.VSCODE, () => store.remember('msg-1'));

      expect(redis.set).toHaveBeenCalledWith('chat:turn-client:msg-1', 'VSCODE', 86_400);
      await expect(store.recall('msg-1')).resolves.toBe(ClientSurface.VSCODE);
    });

    it('saves nothing when the client is unknown', async () => {
      redis.set.mockClear();

      await store.remember('msg-2');

      expect(redis.set).not.toHaveBeenCalled();
      await expect(store.recall('msg-2')).resolves.toBeUndefined();
    });

    // Analytics must never cost a turn.
    it('never fails when the store is down', async () => {
      const broken = new TurnClientStore({
        get: vi.fn().mockRejectedValue(new Error('down')),
        set: vi.fn().mockRejectedValue(new Error('down')),
      });

      await expect(
        runWithClientSurface(ClientSurface.WEB, () => broken.remember('m')),
      ).resolves.toBeUndefined();
      await expect(broken.recall('m')).resolves.toBeUndefined();
    });
  });

  // The main Redis client queues forever while Redis is down. A statistic must
  // never hold a send or a routed answer.
  describe('when Redis stops answering', () => {
    const hung = (): Promise<never> => new Promise<never>(() => {});

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives up saving and reading after a quarter of a second', async () => {
      const store = new TurnClientStore({ get: vi.fn(hung), set: vi.fn(hung) });
      const done: string[] = [];
      const saving = runWithClientSurface(ClientSurface.VSCODE, () => store.remember('m')).then(
        () => done.push('saved'),
      );
      const reading = store.recall('m').then((client) => done.push(`read ${String(client)}`));

      await vi.advanceTimersByTimeAsync(260);
      await Promise.all([saving, reading]);

      expect(done.sort()).toEqual(['read undefined', 'saved']);
    });
  });

  describe('on the meter', () => {
    let meter: { reserve: Mock };
    let access: AccessControlService;
    let finalizeQuota: Mock;
    const reservation = {
      userId: 'u1',
      requestId: 'r1',
      provider: 'GEMINI',
      model: 'm',
      surface: PaygSurface.CHAT,
      promptTokens: 1,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: 10,
    };
    const usage = {
      userId: 'u1',
      planId: null,
      inputTokens: 1,
      outputTokens: 2,
      provider: 'GEMINI',
      model: 'm',
    };

    beforeEach(() => {
      meter = { reserve: vi.fn().mockResolvedValue({ metered: false }) };
      finalizeQuota = vi.fn().mockResolvedValue(undefined);
      vi.spyOn(EntitlementsAdapter.prototype, 'finalizeQuota').mockImplementation(finalizeQuota);
      access = new AccessControlService(meter as unknown as PaygMeter);
    });

    afterEach(() => vi.restoreAllMocks());

    it('sends the client on the credit reservation and on the quota record', async () => {
      await runWithClientSurface(ClientSurface.CLI, async () => {
        await access.reserveCredit(reservation);
        await access.recordUsage(usage);
      });

      expect(meter.reserve).toHaveBeenCalledWith({ ...reservation, clientKind: 'CLI' });
      expect(finalizeQuota).toHaveBeenCalledWith(expect.objectContaining({ clientKind: 'CLI' }));
    });

    it('sends the body it always sent when the client is unknown', async () => {
      await access.reserveCredit(reservation);
      await access.recordUsage(usage);

      expect(meter.reserve.mock.calls[0]?.[0]).not.toHaveProperty('clientKind');
      expect(finalizeQuota.mock.calls[0]?.[0]).not.toHaveProperty('clientKind');
    });
  });

  describe('on routed work, which carries no token', () => {
    it('answers a routed turn as the client that sent it', async () => {
      const seen: unknown[] = [];
      const turnClients = { recall: vi.fn().mockResolvedValue(ClientSurface.VSCODE) };
      const moduleReference = await Test.createTestingModule({
        providers: [
          ChatMessagesService,
          {
            provide: RabbitMQService,
            useValue: { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() },
          },
          {
            provide: RuntimeV2LoopManager,
            useValue: {
              tryHandleRouted: vi.fn(async () => {
                seen.push(currentClientKind());
                return true;
              }),
            },
          },
          { provide: ChatThreadsRepository, useValue: {} },
          { provide: ChatMessagesRepository, useValue: {} },
          { provide: TurnClientStore, useValue: turnClients },
        ],
      })
        .useMocker(() => inertDouble())
        .compile();

      await moduleReference.get(ChatMessagesService)['onMessageRouted']({
        messageId: 'msg-9',
        threadId: 't',
        selectedProvider: 'GEMINI',
        selectedModel: 'm',
        routingMode: 'AUTO',
      });

      expect(turnClients.recall).toHaveBeenCalledWith('msg-9');
      expect(seen).toEqual([ClientSurface.VSCODE]);
    });

    it('continues an agent run as the client that started it', async () => {
      const seen: unknown[] = [];
      const loop = {
        continueAfterResult: vi.fn(async () => {
          seen.push(currentClientKind());
        }),
      };
      const service = new RuntimeV2CommandService(
        { findById: vi.fn().mockResolvedValue({ userId: 'u1' }) } as never,
        {
          resolveBinding: vi.fn().mockResolvedValue({ messageId: 'msg-start' }),
          submitResult: vi.fn().mockResolvedValue({ replayed: false }),
        } as never,
        loop as never,
        { effectiveBinding: vi.fn(async (binding: unknown) => binding) } as never,
        { mimeTypes: vi.fn() } as never,
        { recall: vi.fn().mockResolvedValue(ClientSurface.CLI) } as never,
      );

      // The result is posted by a token that claims another app: the run keeps its own.
      await runWithClientSurface(ClientSurface.WEB, () =>
        service.submitResult('u1', 't', 'run-1', {
          generation: 'g',
          result: { continuation: { action: 'continue' } },
        } as never),
      );

      expect(seen).toEqual([ClientSurface.CLI]);
    });
  });

  describe('agent usage events (audit usage and tracing)', () => {
    const binding = {
      ownerId: 'owner_1',
      threadId: 'thread_1',
      messageId: 'message_1',
      runId: 'run_1',
      generation: 'gen_1',
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      claimId: 'claim_0000001',
      toolDefinitions: [],
    };
    const reply = {
      content: 'SECRET ANSWER',
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      inputTokens: 120,
      outputTokens: 40,
      latencyMs: 900,
      usedFallback: false,
      tokenEstimated: false,
      tokenSource: 'NATIVE',
    };
    type Internals = {
      callRuntimeProvider: (bound: unknown, ctx: unknown, mode: string) => Promise<unknown>;
      repairTurn: (
        bound: unknown,
        ctx: unknown,
        mode: string,
        rejection: unknown,
        attempt: number,
      ) => Promise<unknown>;
    };
    const build = (publish: Mock): Internals =>
      new RuntimeV2LoopManager(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { callProvider: vi.fn().mockResolvedValue(reply) } as never,
        {} as never,
        { publish } as never,
      ) as unknown as Internals;

    it('publishes one completion per paid call, with usage and no text', async () => {
      const publish = vi.fn().mockResolvedValue(undefined);
      const loop = build(publish);

      await runWithClientSurface(ClientSurface.VSCODE, async () => {
        await loop.callRuntimeProvider(binding, { systemPrompt: 'SECRET PROMPT' }, 'MANUAL_MODEL');
        await loop.repairTurn(binding, { systemPrompt: 'x' }, 'MANUAL_MODEL', new Error('bad'), 1);
      });

      expect(publish).toHaveBeenCalledTimes(2);
      const [pattern, event] = publish.mock.calls[0] ?? [];
      expect(pattern).toBe(EventPattern.MESSAGE_COMPLETED);
      expect(event).toMatchObject({
        messageId: 'message_1',
        threadId: 'thread_1',
        userId: 'owner_1',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        inputTokens: 120,
        outputTokens: 40,
        latencyMs: 900,
        useMemory: false,
        tokenContext: 'CODING_AGENT',
        clientSurface: 'VSCODE',
      });
      // The zero-retention shape: nothing for memory-service to learn from, and
      // nothing of the run's text on the bus.
      expect(event).not.toHaveProperty('content');
      expect(event).not.toHaveProperty('userContent');
      expect(JSON.stringify(publish.mock.calls)).not.toContain('SECRET');
    });

    it('never fails the turn when the bus is down', async () => {
      const loop = build(vi.fn().mockRejectedValue(new Error('broker down')));

      await expect(loop.callRuntimeProvider(binding, {}, 'MANUAL_MODEL')).resolves.toMatchObject({
        provider: 'GEMINI',
      });
    });
  });
});
