import { HttpStatus } from '@nestjs/common';
import { type Mock, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    }),
  },
}));

/**
 * Shared-meter plan M1.5, M1.6 and M1.7: a refusal mid-run ends the run with
 * the web's machine code, an AUTO run's routed model is checked against the
 * plan, and every paid call has its own credit request id.
 */
describe('RuntimeV2LoopManager on the shared meter', () => {
  const definition = {
    schemaVersion: '2.0',
    name: 'workspace.files',
    version: '2.0.0',
    description: 'Bounded workspace discovery.',
    operations: ['list'],
    riskClasses: ['inspect'],
    targetIds: ['target:workspace'],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
  const binding = {
    ownerId: 'owner_1',
    threadId: 'thread_1',
    messageId: 'message_1',
    runId: `run_${'a'.repeat(32)}`,
    generation: `gen_${'b'.repeat(32)}`,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    claimId: 'claim_0000001',
    epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
    toolDefinitions: [definition],
  };
  const validTool = JSON.stringify({
    kind: 'tool',
    toolName: 'workspace.files',
    toolVersion: '2.0.0',
    operation: 'list',
    arguments: { rootKey: 'workspace-1', path: '' },
    targetId: 'target:workspace',
  });
  const announcement = "I'll start by listing the workspace.";

  const refusal = (code: string, status: HttpStatus): BusinessException =>
    new BusinessException('refused', code, status);

  type Internals = {
    callRuntimeProvider: (bound: unknown, ctx: unknown, mode: string) => Promise<unknown>;
    callWithRepair: (bound: unknown, ctx: unknown, mode: string) => Promise<unknown>;
    turnWithDriftCorrection: (
      bound: unknown,
      ctx: unknown,
      mode: string,
      turn: unknown,
    ) => Promise<unknown>;
  };

  let callProvider: Mock;
  let store: {
    appendUsage: Mock;
    claimRouted: Mock;
    markProviderDispatched: Mock;
    resolveMessageBinding: Mock;
    terminalize: Mock;
    appendModelOutput: Mock;
    admitInvocation: Mock;
  };
  let access: { assertRoutedAgentModel: Mock };
  let manager: RuntimeV2LoopManager;

  beforeEach(() => {
    callProvider = vi.fn().mockResolvedValue({ content: validTool });
    store = {
      appendUsage: vi.fn(),
      claimRouted: vi.fn().mockResolvedValue({ claimed: true, claimId: 'claim_0000001' }),
      markProviderDispatched: vi.fn(),
      resolveMessageBinding: vi.fn().mockResolvedValue(binding),
      terminalize: vi.fn(),
      appendModelOutput: vi.fn(),
      admitInvocation: vi.fn(),
    };
    access = { assertRoutedAgentModel: vi.fn().mockResolvedValue(undefined) };
    manager = new RuntimeV2LoopManager(
      { create: vi.fn(), findById: vi.fn().mockResolvedValue({ metadata: {} }) } as never,
      { findById: vi.fn().mockResolvedValue({ id: 'thread_1', userId: 'owner_1' }) } as never,
      store as never,
      { build: vi.fn().mockResolvedValue({ context: { systemPrompt: 'base' } }) } as never,
      { callProvider } as never,
      access as never,
    );
  });

  const internals = (): Internals => manager as unknown as Internals;
  const requestIds = (): string[] =>
    callProvider.mock.calls.map((args) => (args[9] as { requestId: string }).requestId);

  describe('one credit request id per paid call (M1.7)', () => {
    it('never repeats an id across the turns of a run', async () => {
      // The first turn and a continuation of the same run: same run, same
      // generation, attempt 0 both times. auth answers a repeated id with the
      // open hold of the earlier call.
      await internals().callRuntimeProvider(binding, {}, 'MANUAL_MODEL');
      await internals().callRuntimeProvider(binding, {}, 'MANUAL_MODEL');
      await internals().callRuntimeProvider(binding, {}, 'MANUAL_MODEL');

      expect(new Set(requestIds()).size).toBe(3);
    });

    it('never repeats a repair id across turns', async () => {
      const wrongTool = validTool.replace('workspace.files', 'workspace.shell');
      callProvider
        .mockResolvedValueOnce({ content: wrongTool })
        .mockResolvedValueOnce({ content: validTool })
        .mockResolvedValueOnce({ content: wrongTool })
        .mockResolvedValueOnce({ content: validTool });

      await internals().callWithRepair(binding, { systemPrompt: 'base' }, 'MANUAL_MODEL');
      await internals().callWithRepair(binding, { systemPrompt: 'base' }, 'MANUAL_MODEL');

      expect(new Set(requestIds()).size).toBe(4);
    });

    it('keeps the run in the id and stays inside the length auth accepts', async () => {
      await internals().callRuntimeProvider(binding, {}, 'MANUAL_MODEL');

      expect(requestIds()[0]).toContain(binding.runId);
      // auth caps a credit request id at 128; the one provider retry adds a suffix.
      expect((requestIds()[0] ?? '').length).toBeLessThanOrEqual(110);
    });
  });

  describe('a refusal mid-run (M1.5)', () => {
    const payload = {
      messageId: 'message_1',
      threadId: 'thread_1',
      selectedProvider: 'GEMINI',
      selectedModel: 'gemini-2.5-flash',
      routingMode: 'MANUAL_MODEL',
    };
    const run = (routingMode = 'MANUAL_MODEL'): Promise<boolean> =>
      manager.tryHandleRouted({ ...payload, routingMode } as never);

    it.each([
      ['QUOTA_DAILY_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS],
      ['QUOTA_WEEKLY_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS],
      ['QUOTA_MONTHLY_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS],
      ['PROVIDER_COST_BUDGET_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS],
      ['PLAN_TRIAL_EXPIRED', HttpStatus.FORBIDDEN],
    ])('ends as run.failed carrying %s', async (code, status) => {
      callProvider.mockRejectedValue(refusal(code, status));

      await expect(run()).rejects.toMatchObject({ code });

      expect(store.terminalize).toHaveBeenCalledTimes(1);
      expect(store.terminalize.mock.calls[0]?.[0]).toMatchObject({
        status: 'failed',
        reason: { code },
      });
      expect(callProvider).toHaveBeenCalledTimes(1);
    });

    it('ends a credit refusal as run.paused with the credit code', async () => {
      callProvider.mockRejectedValue(refusal('PAYG_CREDIT_EXHAUSTED', HttpStatus.PAYMENT_REQUIRED));

      await expect(run()).rejects.toMatchObject({ code: 'PAYG_CREDIT_EXHAUSTED' });

      expect(store.terminalize.mock.calls[0]?.[0]).toMatchObject({
        status: 'paused',
        reason: { code: 'PAYG_CREDIT_EXHAUSTED' },
      });
    });

    it.each([
      ['QUOTA_DAILY_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS],
      ['PROVIDER_COST_BUDGET_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS],
      ['PAYG_CREDIT_EXHAUSTED', HttpStatus.PAYMENT_REQUIRED],
      ['PLAN_TRIAL_EXPIRED', HttpStatus.FORBIDDEN],
    ])('is never swallowed by an intent correction (%s)', async (code, status) => {
      // The correction retries a failed call and then reports "announced without
      // acting", which hid the real reason from the user.
      callProvider.mockRejectedValue(refusal(code, status));

      await expect(
        internals().turnWithDriftCorrection(binding, { systemPrompt: 'base' }, 'MANUAL_MODEL', {
          response: { content: announcement },
          output: { kind: 'final', content: announcement },
        }),
      ).rejects.toMatchObject({ code });

      expect(callProvider).toHaveBeenCalledTimes(1);
    });
  });

  describe('an AUTO run (M1.6)', () => {
    const routed = {
      messageId: 'message_1',
      threadId: 'thread_1',
      selectedProvider: 'GEMINI',
      selectedModel: 'gemini-2.5-pro',
      routingMode: 'AUTO',
    };

    it('calls no model when the routed pick is not on the plan', async () => {
      access.assertRoutedAgentModel.mockRejectedValue(
        refusal('MODEL_NOT_ALLOWED_FOR_PLAN', HttpStatus.FORBIDDEN),
      );

      await expect(manager.tryHandleRouted(routed as never)).rejects.toMatchObject({
        code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
      });

      expect(access.assertRoutedAgentModel).toHaveBeenCalledWith(
        'owner_1',
        'GEMINI',
        'gemini-2.5-flash',
        {},
      );
      expect(callProvider).not.toHaveBeenCalled();
      expect(store.terminalize.mock.calls[0]?.[0]).toMatchObject({
        status: 'failed',
        reason: { code: 'MODEL_NOT_ALLOWED_FOR_PLAN' },
      });
    });

    it('does not re-check a model the user named: admission already did', async () => {
      await manager.tryHandleRouted({ ...routed, routingMode: 'MANUAL_MODEL' } as never);

      expect(access.assertRoutedAgentModel).not.toHaveBeenCalled();
      expect(callProvider).toHaveBeenCalled();
    });
  });
});
