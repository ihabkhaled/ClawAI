import { PlanModelAccessMode } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import type { RuntimeStartDto } from '../../dto/runtime-v2.dto';
import { runtimeV2Sha256 } from '../../utilities/runtime-v2-identity.utility';
import { RuntimeV2AccessService } from '../runtime-v2-access.service';
import { RuntimeV2RunService } from '../runtime-v2-run.service';

/**
 * Shared-meter plan M1.3 and M1.6 at the run start.
 *
 * An agent run stored its first message with a plain insert, so it never met the
 * daily message limit, yet it counted against the web's. AUTO, the extension's
 * default, was published to routing without the plan.
 */
const { httpRequest, appConfigGet } = vi.hoisted(() => ({
  httpRequest: vi.fn(),
  appConfigGet: vi.fn(),
}));
vi.mock('../../../../common/utilities/http-client.utility', () => ({ httpRequest }));
vi.mock('../../../../common/utilities/inter-service-auth.utility', () => ({
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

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

const plan = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  userId: ownerId,
  isAdmin: false,
  plan: { id: 'p1', limits: { messagesPerDay: 20 } },
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: ['FREE', 'CHEAP'],
  allowedModels: [],
  freeCreditMaxModelOutputMicroUsd: 4_000_000,
  ...overrides,
});

describe('RuntimeV2RunService.start on the shared meter', () => {
  let messages: {
    createUserMessageWithinDailyLimit: Mock;
    create: Mock;
    findById: Mock;
    updateMetadata: Mock;
    deleteById: Mock;
  };
  let access: { entitlementsFor: Mock; reserveStart: Mock; releaseStart: Mock };
  let store: { start: Mock; cancel: Mock };
  let rabbit: { publishConfirmed: Mock };
  let service: RuntimeV2RunService;

  const ack = (replayed: boolean) => ({
    runId: 'runtime_run_000001',
    generation: 'runtime_generation_1',
    messageId: 'msg_1',
    sequence: 0,
    replayed,
  });

  beforeEach(() => {
    messages = {
      createUserMessageWithinDailyLimit: vi.fn(async () => ({ id: 'msg_1' })),
      create: vi.fn(),
      findById: vi.fn(),
      updateMetadata: vi.fn(),
      deleteById: vi.fn(),
    };
    access = {
      entitlementsFor: vi.fn(async () => plan()),
      reserveStart: vi.fn(),
      releaseStart: vi.fn(),
    };
    store = { start: vi.fn(async () => ack(false)), cancel: vi.fn() };
    rabbit = { publishConfirmed: vi.fn(async () => {}) };
    service = new RuntimeV2RunService(
      { findById: vi.fn(async () => ({ id: 't', userId: ownerId })) } as never,
      messages as never,
      access as never,
      store as never,
      rabbit as never,
    );
  });

  describe('the daily message limit (M1.3)', () => {
    it('stores the first message through the web limit insert, with the plan limit', async () => {
      await service.start(ownerId, request());

      expect(messages.createUserMessageWithinDailyLimit).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ role: 'USER', content: 'List the files.' }),
        20,
      );
      expect(messages.create).not.toHaveBeenCalled();
    });

    it('passes null for an unlimited plan and for an administrator', async () => {
      access.entitlementsFor.mockResolvedValue(plan({ isAdmin: true }));

      await service.start(ownerId, request());

      expect(messages.createUserMessageWithinDailyLimit.mock.calls[0]?.[2]).toBeNull();
    });

    it('refuses with the web code, ends the run and publishes nothing', async () => {
      messages.createUserMessageWithinDailyLimit.mockResolvedValue(null);

      await expect(service.start(ownerId, request())).rejects.toMatchObject({
        code: 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
        status: 429,
      });

      expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
      expect(store.cancel).toHaveBeenCalledTimes(1);
      expect(access.releaseStart).toHaveBeenCalledWith(ownerId, 'runtime_request_00001');
      expect(messages.deleteById).not.toHaveBeenCalled();
    });

    it('counts a replayed start once: it inserts no second message', async () => {
      store.start.mockResolvedValue(ack(true));
      messages.findById.mockResolvedValue({
        id: 'msg_1',
        metadata: {
          runtimeV2: {
            runId: 'runtime_run_000001',
            generation: 'runtime_generation_1',
            clientRequestId: 'runtime_request_00001',
            publicationState: 'confirmed',
          },
        },
      });

      await service.start(ownerId, request());

      expect(messages.createUserMessageWithinDailyLimit).not.toHaveBeenCalled();
      expect(messages.create).not.toHaveBeenCalled();
    });

    it('admits nothing when the trial is over, and keeps that reason', async () => {
      access.entitlementsFor.mockRejectedValue(
        new BusinessException('Plan trial expired', 'PLAN_TRIAL_EXPIRED', 403),
      );

      await expect(service.start(ownerId, request())).rejects.toMatchObject({
        code: 'PLAN_TRIAL_EXPIRED',
      });
      expect(access.reserveStart).not.toHaveBeenCalled();
      expect(store.start).not.toHaveBeenCalled();
    });
  });

  describe('routing an AUTO run with the plan (M1.6)', () => {
    const published = (): Record<string, unknown> =>
      rabbit.publishConfirmed.mock.calls[0]?.[1] as Record<string, unknown>;

    it('sends the plan access mode, classes, models and free price limit', async () => {
      await service.start(ownerId, request({ provider: 'AUTO', model: 'AUTO' }));

      expect(published()).toMatchObject({
        routingMode: 'AUTO',
        runtimeV2: true,
        modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
        allowedCostClasses: ['FREE', 'CHEAP'],
        // A cost-class plan has no model list: the deny-all key, never "no restriction".
        allowedModels: [expect.stringContaining('DENY_ALL')],
        freeModelPriceCap: 4_000_000,
      });
      expect(published()).not.toHaveProperty('forcedProvider');
    });

    it('sends an allow list as it is, with no price limit when the plan has none', async () => {
      access.entitlementsFor.mockResolvedValue(
        plan({
          modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
          allowedModels: [{ provider: 'GEMINI', model: 'gemini-2.5-flash', isAllowed: true }],
          freeCreditMaxModelOutputMicroUsd: null,
        }),
      );

      await service.start(ownerId, request({ provider: 'AUTO', model: 'AUTO' }));

      // `null` means no limit, exactly what a web send publishes.
      expect(published()).toMatchObject({
        allowedModels: ['GEMINI/gemini-2.5-flash'],
        freeModelPriceCap: null,
      });
    });

    it('leaves a pinned run exactly as before', async () => {
      await service.start(ownerId, request());

      expect(published()).toMatchObject({
        routingMode: 'MANUAL_MODEL',
        forcedProvider: 'GEMINI',
        allowedModels: ['GEMINI/gemini-2.5-flash'],
      });
      expect(published()).not.toHaveProperty('modelAccessMode');
    });
  });
});

describe('RuntimeV2AccessService admission codes', () => {
  const access = new RuntimeV2AccessService({} as never);

  beforeEach(() => {
    appConfigGet.mockReturnValue({ AUTH_SERVICE_URL: 'http://auth:4001' });
    httpRequest.mockReset();
  });

  const answer = (status: number, code?: string): void => {
    httpRequest.mockResolvedValue({
      ok: false,
      status,
      data: code === undefined ? {} : { statusCode: status, code, errorCode: code },
    });
  };

  it.each([
    [429, 'QUOTA_DAILY_EXCEEDED'],
    [429, 'QUOTA_WEEKLY_EXCEEDED'],
    [429, 'QUOTA_MONTHLY_EXCEEDED'],
    [429, 'PROVIDER_COST_BUDGET_EXCEEDED'],
    [403, 'PLAN_TRIAL_EXPIRED'],
  ])('keeps auth status %s code %s', async (status, code) => {
    answer(status, code);

    await expect(access.reserveStart(ownerId, request())).rejects.toMatchObject({ code, status });
  });

  it.each([
    [429, undefined, 'RUNTIME_QUOTA_EXCEEDED'],
    [429, 'RUNTIME_QUOTA_EXCEEDED', 'RUNTIME_QUOTA_EXCEEDED'],
    [403, 'RUNTIME_MODEL_DENIED', 'RUNTIME_ADMISSION_DENIED'],
    [403, 'SOMETHING_INTERNAL', 'RUNTIME_ADMISSION_DENIED'],
    [409, undefined, 'RUNTIME_ADMISSION_CONFLICT'],
    [500, 'QUOTA_DAILY_EXCEEDED', 'RUNTIME_ADMISSION_UNAVAILABLE'],
  ])('maps auth status %s code %s to %s', async (status, code, expected) => {
    answer(status, code);

    await expect(access.reserveStart(ownerId, request())).rejects.toMatchObject({ code: expected });
  });

  it('tells auth it routes an AUTO run with the plan, and only then', async () => {
    httpRequest.mockResolvedValue({ ok: false, status: 409, data: {} });
    const headersOf = (call: number): Record<string, string> =>
      (httpRequest.mock.calls[call]?.[0] as { headers: Record<string, string> }).headers;

    await expect(
      access.reserveStart(ownerId, request({ provider: 'AUTO', model: 'AUTO' })),
    ).rejects.toBeDefined();
    await expect(access.reserveStart(ownerId, request())).rejects.toBeDefined();

    expect(headersOf(0)['x-claw-runtime-plan-routing']).toBe('1');
    expect(headersOf(1)).not.toHaveProperty('x-claw-runtime-plan-routing');
  });
});
