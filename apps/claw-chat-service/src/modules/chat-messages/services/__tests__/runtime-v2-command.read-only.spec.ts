import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import type { RuntimeResultDto } from '../../dto/runtime-v2.dto';
import { RuntimeV2CommandService } from '../runtime-v2-command.service';

/**
 * A read-only run never issues a non-read invocation (the loop refuses it first), so a client that posts a result for
 * one is posting for an invocation the run does not hold. The store refuses that, and the command service must then
 * record nothing and continue nothing: the loop cannot be bypassed by posting results.
 */
const OWNER = 'owner-1';

function result(invocationId: string): RuntimeResultDto {
  return {
    generation: 'generation_1',
    idempotencyKey: 'result_key_1',
    epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
    result: {
      schemaVersion: '2.0',
      invocationId,
      status: 'succeeded',
      structured: { written: true },
      receipt: {
        schemaVersion: '2.0',
        receiptId: 'receipt_1',
        invocationId,
        argumentHash: `sha256:${'a'.repeat(64)}`,
        startedAt: '2026-09-30T10:00:00.000Z',
        completedAt: '2026-09-30T10:00:01.000Z',
        durationMs: 1_000,
        outputBytes: 10,
        truncated: false,
        redactionApplied: false,
      },
      continuation: { action: 'continue', nextTurnId: 'runtime_turn_00000002' },
    },
  };
}

describe('RuntimeV2CommandService results for invocations the run never issued', () => {
  it('records nothing and continues nothing when the store refuses the invocation', async () => {
    const store = {
      resolveBinding: vi.fn().mockResolvedValue({ ownerId: OWNER, threadId: 'thread-1' }),
      submitResult: vi
        .fn()
        .mockRejectedValue(
          new BusinessException('Runtime run not found', 'RUNTIME_RUN_NOT_FOUND', 404),
        ),
      terminalize: vi.fn(),
    };
    const loop = { continueAfterResult: vi.fn() };
    const commands = new RuntimeV2CommandService(
      { findById: vi.fn().mockResolvedValue({ userId: OWNER }) } as never,
      store as never,
      loop as never,
      { effectiveBinding: vi.fn() } as never,
      { mimeTypes: vi.fn() } as never,
    );

    await expect(
      commands.submitResult(OWNER, 'thread-1', 'run-1', result('runtime_invocation_never_issued')),
    ).rejects.toMatchObject({ code: 'RUNTIME_RUN_NOT_FOUND' });

    expect(loop.continueAfterResult).not.toHaveBeenCalled();
    expect(store.terminalize).not.toHaveBeenCalled();
  });
});
