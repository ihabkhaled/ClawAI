import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FileSlotManager } from '../file-slot.manager';

// ADR-319: a slot given back says how the try ended, so auth-service can decide whether the model tokens of the try
// (an Office edit plan, for one) are given back. Only the code is new here; the allowance itself is unchanged.
function setup() {
  const settle = vi.fn().mockResolvedValue({ settled: true });
  const adapter = {
    reserveFeatureUsage: vi
      .fn()
      .mockResolvedValue({ allowed: true, reservationId: 'slot-1', existing: null }),
    settleFeatureUsage: settle,
    renewFeatureLease: vi.fn().mockResolvedValue({ renewed: true }),
  };
  const manager = new FileSlotManager(
    { save: vi.fn().mockResolvedValue(undefined) } as never,
    { get: () => 1 } as never,
    adapter as never,
  );
  const job = (make: () => Promise<{ ok: boolean; code?: string }>) => ({
    userId: 'u1',
    reservation: { userMessageId: 'm1', operationIndex: 0, regenerateCounter: 0 },
    make,
    isDelivered: (value: { ok: boolean }) => value.ok,
    failureCode: (value: { ok: boolean; code?: string }) => value.code,
    answerSchema: z.object({ ok: z.boolean() }) as never,
  });
  return { manager, settle, job };
}

describe('FileSlotManager: how a try without a file ended', () => {
  it('gives the code of an attempt that made no file with the slot', async () => {
    const { manager, settle, job } = setup();

    await manager.run(job(async () => ({ ok: false, code: 'ENGINE_UNAVAILABLE' })));

    expect(settle).toHaveBeenCalledWith('slot-1', 'RELEASE', { code: 'ENGINE_UNAVAILABLE' });
  });

  it('counts a delivered file and says no code', async () => {
    const { manager, settle, job } = setup();

    await manager.run(job(async () => ({ ok: true, code: 'IGNORED' })));

    expect(settle).toHaveBeenCalledWith('slot-1', 'CONSUME');
  });

  it('says an internal error when the work itself threw', async () => {
    const { manager, settle, job } = setup();

    await expect(
      manager.run(
        job(async () => {
          throw new Error('boom');
        }),
      ),
    ).rejects.toThrow('boom');

    expect(settle).toHaveBeenCalledWith('slot-1', 'RELEASE', { code: 'INTERNAL_ERROR' });
  });
});
