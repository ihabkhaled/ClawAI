import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Redis from 'ioredis';

import { AppConfig } from '../../../../app/config/app.config';
import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { RedisClientAdapter } from '../../../../infrastructure/redis/redis-client.adapter';
import {
  ZERO_RETENTION_JOURNAL_KEEP_MS,
  ZERO_RETENTION_PREVIEW_LEASE_SECONDS,
  ZERO_RETENTION_RECHECK_MS,
} from '../../constants/zero-retention.constants';
import type { RuntimeStartDto } from '../../dto/runtime-v2.dto';
import { RuntimeV2ChatTurnManager } from '../../managers/runtime-v2-chat-turn.manager';
import { PluginConsentState } from '../../enums/plugin-consent-state.enum';
import { ZeroRetentionPreviewService } from '../../services/zero-retention-preview.service';
import { ZeroRetentionService } from '../../services/zero-retention.service';
import type { AppApprovalNotice } from '../../types/app-approval.types';
import type { AssembledContext } from '../../types/context.types';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { runtimeV2Sha256 } from '../../utilities/runtime-v2-identity.utility';
import { runtimeV2KeyFamily } from '../../utilities/runtime-v2-key.utility';
import { RuntimeV2Store } from '../runtime-v2.store';
import { ZeroRetentionMarkerStore } from '../zero-retention-marker.store';
import { ZeroRetentionRepository } from '../zero-retention.repository';
import { ZeroRetentionRunStore } from '../zero-retention-run.store';
import { zeroRetentionPrisma } from './support-zero-retention-prisma.helper';

// A private run keeps nothing after it ends, on a real Redis: every key and value is searched for the words.
const WORDS = 'move-the-quarterly-review-to-friday';
const ownerId = 'private_e2e_owner_0001';
const threadId = 'private_e2e_thread_001';
const epochs = { account: 1, workspace: 1, target: 1, policy: 1 };
const question: AppApprovalNotice = {
  type: 'app.approval.requested',
  payload: {
    requestId: 'private-request-1',
    appName: 'Mail',
    toolName: 'send',
    toolTitle: 'Send mail',
    riskLevel: 'WRITE' as never,
    argsPreview: `{"text":"${WORDS}"}`,
    expiresAt: '2026-12-25T10:00:00.000Z',
    options: { allowChat: true, always: true, alwaysNeedsConfirmation: false },
  },
};

describe('a private run on a real Redis', () => {
  const client = new Redis(AppConfig.runtimeV2RedisTestUrl(), { maxRetriesPerRequest: 1 });
  const redis = new RedisService(new RedisClientAdapter(client));
  const store = new RuntimeV2Store(redis);
  const runs = new ZeroRetentionRunStore(redis);
  const previews = new ZeroRetentionPreviewService(runs);
  const findMany = vi.fn(async () => [{ id: 'prompt', metadata: null }]);
  const update = vi.fn(async () => ({}));
  const resetReplay = vi.fn(async () => {});
  const service = new ZeroRetentionService(
    new ZeroRetentionMarkerStore(redis),
    new ZeroRetentionRepository(zeroRetentionPrisma(findMany, update)),
    store,
    runs,
    { resetReplay } as never,
  );
  let serial = 0;

  async function valueOf(key: string): Promise<string> {
    switch (await client.type(key)) {
      case 'hash':
        return JSON.stringify(await client.hgetall(key));
      case 'zset':
        return (await client.zrange(key, '0', '-1')).join('\n');
      case 'list':
        return (await client.lrange(key, 0, -1)).join('\n');
      default:
        return (await client.get(key)) ?? '';
    }
  }

  async function everything(): Promise<string> {
    const keys = await client.keys('*');
    return (await Promise.all(keys.map(async (key) => `${key} ${await valueOf(key)}`))).join('\n');
  }

  async function started(): Promise<RuntimeV2BoundInput & { claimId: string }> {
    serial += 1;
    const messageId = `private_e2e_message_${String(serial)}`;
    const request: RuntimeStartDto = {
      schemaVersion: '2.0',
      threadId,
      clientRequestId: `private_e2e_request_${String(serial)}`,
      idempotencyKey: `private_e2e_start_${String(serial)}`,
      prompt: 'hello',
      manifestHash: `sha256:${'b'.repeat(64)}`,
      toolCatalogHash: runtimeV2Sha256('[]'),
      toolDefinitions: [],
      readOnly: true,
      provider: 'OLLAMA',
      model: 'qwen3:1.7b',
      epochs,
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
    const ack = await store.start({ ownerId, messageId, request, ttlSeconds: 3_600 });
    await service.markRuntimeRun(ack.runId, threadId);
    const bound: RuntimeV2BoundInput = {
      ownerId,
      threadId,
      messageId,
      clientRequestId: request.clientRequestId,
      startIdempotencyKey: request.idempotencyKey,
      manifestHash: request.manifestHash,
      toolCatalogHash: request.toolCatalogHash,
      toolDefinitions: [],
      provider: request.provider,
      model: request.model,
      runId: ack.runId,
      generation: ack.generation,
      epochs,
      ttlSeconds: 3_600,
    };
    const claim = await store.claimRouted({ ...bound, deliveryId: `delivery_${String(serial)}` });
    return { ...bound, claimId: claim.claimId };
  }

  /** The listener the engine itself puts on the turn, so the question takes its real way. */
  async function listenerOf(
    bound: RuntimeV2BoundInput,
  ): Promise<AssembledContext['approvalListener']> {
    const message = {
      id: bound.messageId,
      role: 'USER',
      content: 'Send it',
      metadata: { readOnly: true, chatTurn: true, approvalCards: true },
    } as never;
    const needsApp = async (input: { context: object }): Promise<object> => ({
      ...input.context,
      pluginRefs: [{ installId: 'i-1', label: 'Mail' }],
    });
    const turn = new RuntimeV2ChatTurnManager(
      { findRecentByThreadId: async () => [message] } as never,
      undefined as never,
      undefined as never,
      { prepare: needsApp } as never,
      undefined as never,
      undefined as never,
      undefined,
      service,
      undefined,
      store,
      previews,
    );
    const routed = { routingMode: 'MANUAL_MODEL' } as never;
    const context = { systemPrompt: '', threadMessages: [] } as never;
    const tools = await turn.tools(bound, routed, null, message, context, '', undefined);
    return tools.context.approvalListener;
  }

  async function asking(): Promise<RuntimeV2BoundInput & { claimId: string }> {
    const bound = await started();
    await (
      await listenerOf(bound)
    )?.(question);
    return bound;
  }

  beforeAll(async () => {
    await client.ping();
    await client.flushdb();
    service.onModuleInit();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await previews.release('private-request-1');
    await client.flushdb();
    vi.clearAllMocks();
  });

  afterAll(async () => {
    service.onModuleDestroy();
    await client.quit();
  });

  it('never writes the preview into the journal; any replica reads it while the card waits', async () => {
    const bound = await asking();
    const journal = await client.zrange(runtimeV2KeyFamily(bound.runId).events, '0', '-1');
    expect(journal.join('\n')).toContain('app.approval.requested');
    expect(journal.join('\n')).not.toContain(WORDS);
    const otherReplica = new ZeroRetentionPreviewService(new ZeroRetentionRunStore(redis));
    await expect(otherReplica.read('private-request-1')).resolves.toContain(WORDS);
  });

  it('holds nothing once the question ended', async () => {
    const bound = await asking();
    expect(await everything()).toContain(WORDS);
    await (
      await listenerOf(bound)
    )?.({
      type: 'app.approval.resolved',
      payload: { requestId: 'private-request-1', outcome: PluginConsentState.DENIED },
    });
    expect(await everything()).not.toContain(WORDS);
  });

  it('loses the preview by itself when the server dies while the card waits', async () => {
    await asking();
    // A dead server renews nothing: only the lease's own clock is left.
    const [key] = await client.keys('chat:zero-retention:preview:*');
    const left = await client.pttl(key ?? '');
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(ZERO_RETENTION_PREVIEW_LEASE_SECONDS * 1_000);
    previews.onModuleDestroy();
    await vi.waitFor(async () => expect(await everything()).not.toContain(WORDS), {
      timeout: (ZERO_RETENTION_PREVIEW_LEASE_SECONDS + 5) * 1_000,
      interval: 500,
    });
  }, 60_000);

  it('a stopped run: its journal, with what the model said, is gone within the short keep time', async () => {
    const bound = await asking();
    await store.appendModelOutput({
      ...bound,
      idempotencyKey: 'private_e2e_output_0001',
      turnId: 'runtime_turn_0001000000',
      text: WORDS,
    } as never);
    await store.cancel({
      ...bound,
      command: {
        generation: bound.generation,
        idempotencyKey: 'private_e2e_cancel_0001',
        epochs,
        requestedAt: '2026-12-25T10:00:00.000Z',
      },
    });
    const { events, state } = runtimeV2KeyFamily(bound.runId);
    await vi.waitFor(async () =>
      expect(await client.pttl(events)).toBeLessThanOrEqual(ZERO_RETENTION_JOURNAL_KEEP_MS),
    );
    expect(await client.pttl(state)).toBeGreaterThan(ZERO_RETENTION_JOURNAL_KEEP_MS);
    expect(update).toHaveBeenCalledTimes(1);
    expect(resetReplay).toHaveBeenCalledWith(threadId);
    // The key expires on its own clock: moving that clock is the same as waiting.
    await client.pexpire(events, 1);
    await previews.release('private-request-1');
    await vi.waitFor(async () => expect(await everything()).not.toContain(WORDS));
  });

  it('a crashed run, which never ended, is purged by the sweep of any replica once its state is gone', async () => {
    const bound = await started();
    const later = Date.now() + ZERO_RETENTION_RECHECK_MS + 1;
    vi.useFakeTimers({ now: later, toFake: ['Date'] });
    await service.purgeEndedRuns();
    expect(update).not.toHaveBeenCalled();
    await client.del(runtimeV2KeyFamily(bound.runId).state);
    vi.setSystemTime(later + ZERO_RETENTION_RECHECK_MS + 1);
    await service.purgeEndedRuns();
    expect(update).toHaveBeenCalledTimes(1);
    await expect(runs.due()).resolves.toEqual([]);
  });

  it('comes back once after the end, for a row written while the Stop was landing', async () => {
    const bound = await started();
    await store.terminalize({
      ...bound,
      idempotencyKey: 'private_e2e_terminal_01',
      status: 'completed',
      completedAt: '2026-12-25T10:00:00.000Z',
    });
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await vi.waitFor(async () =>
      expect(await client.zcard('chat:zero-retention:open-runs')).toBe(1),
    );
    vi.useFakeTimers({ now: Date.now() + ZERO_RETENTION_RECHECK_MS + 1, toFake: ['Date'] });
    await service.purgeEndedRuns();
    expect(update).toHaveBeenCalledTimes(2);
    expect(await client.zcard('chat:zero-retention:open-runs')).toBe(0);
  });
});
