import { type Mock, vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { BusinessException } from '../../../../common/errors';
import type { RuntimeStartDto } from '../../dto/runtime-v2.dto';
import { runtimeV2Sha256 } from '../../utilities/runtime-v2-identity.utility';
import { RuntimeV2RunService } from '../runtime-v2-run.service';

/**
 * The optional carriers of a Runtime V2 start: what is checked before anything
 * is reserved, what is stored on the first user message and what is published.
 */
const ownerId = 'runtime_owner_000001';
const toolDefinitions = [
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
const request = (overrides: Partial<RuntimeStartDto> = {}): RuntimeStartDto => ({
  schemaVersion: '2.0',
  threadId: 'runtime_thread_00001',
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'List the files.',
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: runtimeV2Sha256(JSON.stringify(toolDefinitions)),
  toolDefinitions,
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
const AUTO = { provider: 'AUTO', model: 'AUTO' };
const ack = (replayed: boolean) => ({
  runId: 'runtime_run_000001',
  generation: 'runtime_generation_1',
  messageId: 'msg_1',
  sequence: 0,
  replayed,
});

describe('RuntimeV2RunService.start carriers', () => {
  let messages: {
    createUserMessageWithinDailyLimit: Mock;
    findById: Mock;
    updateMetadata: Mock;
    deleteById: Mock;
  };
  let access: { entitlementsFor: Mock; reserveStart: Mock; releaseStart: Mock; gateResearch: Mock };
  let store: { start: Mock; cancel: Mock };
  let rabbit: { publishConfirmed: Mock };
  let threads: { findById: Mock };
  let limitBytes: number;

  const build = (): RuntimeV2RunService =>
    new RuntimeV2RunService(
      threads as never,
      messages as never,
      access as never,
      store as never,
      rabbit as never,
      undefined,
      undefined,
      { get: () => limitBytes } as never,
    );
  const stored = (): { content: string; metadata: Record<string, unknown> } =>
    messages.createUserMessageWithinDailyLimit.mock.calls[0]?.[1] as never;
  const nothingHappened = (): void => {
    expect(access.entitlementsFor).not.toHaveBeenCalled();
    expect(access.reserveStart).not.toHaveBeenCalled();
    expect(threads.findById).not.toHaveBeenCalled();
    expect(store.start).not.toHaveBeenCalled();
    expect(messages.createUserMessageWithinDailyLimit).not.toHaveBeenCalled();
    expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    limitBytes = 262_144;
    threads = { findById: vi.fn(async () => ({ id: 't', userId: ownerId })) };
    messages = {
      createUserMessageWithinDailyLimit: vi.fn(async () => ({ id: 'msg_1' })),
      findById: vi.fn(),
      updateMetadata: vi.fn(),
      deleteById: vi.fn(),
    };
    access = {
      entitlementsFor: vi.fn(async () => ({
        isAdmin: true,
        plan: null,
        modelAccessMode: 'ALLOW_ALL',
      })),
      reserveStart: vi.fn(),
      releaseStart: vi.fn(),
      gateResearch: vi.fn(async (_user: string, mode: ResearchMode) => mode),
    };
    store = { start: vi.fn(async () => ack(false)), cancel: vi.fn() };
    rabbit = { publishConfirmed: vi.fn(async () => {}) };
  });

  it('leaves an old request exactly as it was: no new key stored, published or gated', async () => {
    await build().start(ownerId, request());

    expect(Object.keys(stored().metadata)).toEqual(['runtimeV2']);
    expect(stored().content).toBe('List the files.');
    expect(messages.updateMetadata.mock.calls[0]?.[1]).toEqual({
      runtimeV2: expect.objectContaining({ publicationState: 'confirmed' }),
    });
    expect(rabbit.publishConfirmed.mock.calls[0]?.[1]).toEqual({
      messageId: 'msg_1',
      threadId: 'runtime_thread_00001',
      userId: ownerId,
      content: 'List the files.',
      runtimeV2: true,
      routingMode: 'MANUAL_MODEL',
      forcedProvider: 'GEMINI',
      forcedModel: 'gemini-2.5-flash',
      allowedModels: ['GEMINI/gemini-2.5-flash'],
      timestamp: expect.any(String),
    });
    expect(access.gateResearch).not.toHaveBeenCalled();
  });

  describe('workspaceContext', () => {
    it('is refused above the live limit before anything is read, reserved or written', async () => {
      limitBytes = 10;
      await expect(
        build().start(ownerId, request({ workspaceContext: 'a'.repeat(11) })),
      ).rejects.toMatchObject({ code: 'RUNTIME_WORKSPACE_CONTEXT_TOO_LARGE', status: 413 });
      nothingHappened();
    });

    it('is accepted exactly at the limit and counted in bytes', async () => {
      limitBytes = 9;
      await build().start(ownerId, request({ workspaceContext: '\u20ac\u20ac\u20ac' }));
      expect(stored().metadata['workspaceContext']).toBe('\u20ac\u20ac\u20ac');
      limitBytes = 8;
      await expect(
        build().start(ownerId, request({ workspaceContext: '\u20ac\u20ac\u20ac' })),
      ).rejects.toBeInstanceOf(BusinessException);
    });

    it('is stored apart from the content and survives the publication mark', async () => {
      await build().start(ownerId, request({ workspaceContext: 'file a.ts' }));
      expect(stored().content).toBe('List the files.');
      expect(stored().metadata['workspaceContext']).toBe('file a.ts');
      expect(messages.updateMetadata.mock.calls[0]?.[1]).toMatchObject({
        workspaceContext: 'file a.ts',
      });
      expect(JSON.stringify(rabbit.publishConfirmed.mock.calls[0]?.[1])).not.toContain('file a.ts');
    });

    it('reaches the admission with the request, so the estimate can count it', async () => {
      const dto = request({ workspaceContext: 'x'.repeat(400) });
      await build().start(ownerId, dto);
      expect(access.reserveStart).toHaveBeenCalledWith(ownerId, dto);
    });
  });

  describe('researchMode', () => {
    it('refuses Deep research with its own code before anything happens', async () => {
      await expect(
        build().start(ownerId, request({ researchMode: ResearchMode.DEEP_RESEARCH })),
      ).rejects.toMatchObject({ code: 'RUNTIME_RESEARCH_MODE_UNSUPPORTED', status: 400 });
      nothingHappened();
    });

    it('refuses a named mode the plan does not unlock, before reserving a quota', async () => {
      access.gateResearch.mockRejectedValue(
        new BusinessException('Feature disabled', 'PLAN_FEATURE_DISABLED', 403),
      );
      await expect(
        build().start(ownerId, request({ researchMode: ResearchMode.SEARCH })),
      ).rejects.toMatchObject({ code: 'PLAN_FEATURE_DISABLED' });
      expect(access.reserveStart).not.toHaveBeenCalled();
      expect(store.start).not.toHaveBeenCalled();
      expect(messages.createUserMessageWithinDailyLimit).not.toHaveBeenCalled();
    });

    it('stores a permitted mode and provider id under the keys the ordinary send uses', async () => {
      await build().start(
        ownerId,
        request({ researchMode: ResearchMode.SEARCH, researchProviderId: 'serp-1' }),
      );
      expect(access.gateResearch).toHaveBeenCalledWith(ownerId, ResearchMode.SEARCH);
      expect(stored().metadata).toMatchObject({
        researchMode: ResearchMode.SEARCH,
        researchProviderId: 'serp-1',
      });
    });

    it('stores nothing when AUTO is downgraded to NONE on a plan without research', async () => {
      access.gateResearch.mockResolvedValue(ResearchMode.NONE);
      await build().start(ownerId, request({ researchMode: ResearchMode.AUTO }));
      expect(stored().metadata).not.toHaveProperty('researchMode');
    });
  });

  describe('routingMode', () => {
    it('publishes the requested mode when routing chooses the model', async () => {
      await build().start(ownerId, request({ ...AUTO, routingMode: 'LOW_LATENCY' }));
      expect(stored()).toMatchObject({ routingMode: 'LOW_LATENCY' });
      expect(rabbit.publishConfirmed.mock.calls[0]?.[1]).toMatchObject({
        routingMode: 'LOW_LATENCY',
      });
      expect(rabbit.publishConfirmed.mock.calls[0]?.[1]).not.toHaveProperty('forcedProvider');
    });

    it('accepts MANUAL_MODEL with a pinned model', async () => {
      await build().start(ownerId, request({ routingMode: 'MANUAL_MODEL' }));
      expect(stored()).toMatchObject({ routingMode: 'MANUAL_MODEL', provider: 'GEMINI' });
    });

    it.each([
      ['MANUAL_MODEL with the AUTO sentinel', { ...AUTO, routingMode: 'MANUAL_MODEL' as const }],
      ['a routing mode with a pinned model', { routingMode: 'LOCAL_ONLY' as const }],
    ])('refuses %s before anything happens', async (_label, overrides) => {
      await expect(build().start(ownerId, request(overrides))).rejects.toMatchObject({
        code: 'RUNTIME_ROUTING_MODE_CONFLICT',
        status: 400,
      });
      nothingHappened();
    });
  });

  describe('clientIntent and readOnly', () => {
    it('stores the intent as the ordinary send does', async () => {
      await build().start(ownerId, request({ clientIntent: 'explain' }));
      expect(stored().metadata['clientIntent']).toBe('explain');
    });

    it('stores readOnly true and survives the publication mark', async () => {
      await build().start(ownerId, request({ readOnly: true }));
      expect(stored().metadata['readOnly']).toBe(true);
      expect(messages.updateMetadata.mock.calls[0]?.[1]).toMatchObject({ readOnly: true });
    });

    it('stores nothing for readOnly false', async () => {
      await build().start(ownerId, request({ readOnly: false }));
      expect(stored().metadata).not.toHaveProperty('readOnly');
    });
  });

  describe('replay', () => {
    it('inserts nothing again and keeps the stored carriers on the publication mark', async () => {
      store.start.mockResolvedValue(ack(true));
      const pending = {
        workspaceContext: 'file a.ts',
        readOnly: true,
        runtimeV2: {
          runId: 'runtime_run_000001',
          generation: 'runtime_generation_1',
          clientRequestId: 'runtime_request_00001',
          publicationState: 'pending',
        },
      };
      messages.findById.mockResolvedValue({ id: 'msg_1', metadata: pending });

      const result = await build().start(
        ownerId,
        request({ workspaceContext: 'file a.ts', readOnly: true }),
      );

      expect(result).toEqual(ack(true));
      expect(messages.createUserMessageWithinDailyLimit).not.toHaveBeenCalled();
      expect(messages.updateMetadata.mock.calls[0]?.[1]).toMatchObject({
        workspaceContext: 'file a.ts',
        readOnly: true,
        runtimeV2: { publicationState: 'confirmed' },
      });
    });
  });
});

describe('RuntimeV2RunService.start and what the row already holds', () => {
  it('keeps the picked effort, the language and the stored research when it marks the message published', async () => {
    const updateMetadata = vi.fn().mockResolvedValue(undefined);
    const research = { runId: 'research_1', mode: 'SEARCH', bundle: { items: [] } };
    const service = new RuntimeV2RunService(
      {
        findById: vi.fn().mockResolvedValue({ id: 'runtime_thread_00001', userId: ownerId }),
      } as never,
      {
        createUserMessageWithinDailyLimit: vi.fn().mockResolvedValue({ id: 'msg_1' }),
        findById: vi.fn().mockResolvedValue({
          metadata: {
            research,
            runtimeV2Research: 'done',
            effortProfile: 'HIGH',
            appLanguage: 'ar',
          },
        }),
        updateMetadata,
      } as never,
      {
        entitlementsFor: vi.fn().mockResolvedValue({ plan: null }),
        reserveStart: vi.fn(),
        gateResearch: vi.fn().mockResolvedValue(ResearchMode.SEARCH),
      } as never,
      { start: vi.fn().mockResolvedValue(ack(false)) } as never,
      { publishConfirmed: vi.fn() } as never,
    );

    await service.start(ownerId, request({ researchMode: ResearchMode.SEARCH }));

    const written = updateMetadata.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written).toMatchObject({
      research,
      runtimeV2Research: 'done',
      effortProfile: 'HIGH',
      appLanguage: 'ar',
      runtimeV2: { publicationState: 'confirmed' },
    });
  });
});
