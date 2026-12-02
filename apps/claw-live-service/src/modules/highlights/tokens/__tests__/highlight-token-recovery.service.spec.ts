import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightTokenRecoveryService } from '../services/highlight-token-recovery.service';

const role = vi.hoisted(() => ({ holdsMoney: true }));

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleHoldsHighlightMoney: () => role.holdsMoney,
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the token hold sweep', () => {
  // The worker holds no secret and no route: only the roles that hold the money sweep.
  it.each([
    [true, 1],
    [false, 0],
  ])('starts its timer when the role holds money is %s: %i', (holdsMoney, timers) => {
    role.holdsMoney = holdsMoney;
    const interval = vi.spyOn(globalThis, 'setInterval');
    const service = new HighlightTokenRecoveryService({} as never);
    service.onModuleInit();
    expect(interval).toHaveBeenCalledTimes(timers);
    service.onModuleDestroy();
  });

  it('runs one sweep at a time and survives a failure', async () => {
    let finish: (count: number) => void = vi.fn();
    const sweep = vi.fn(() => new Promise<number>((resolve) => (finish = resolve)));
    const service = new HighlightTokenRecoveryService({ sweep } as never);

    const first = service.tick();
    expect(await service.tick()).toBe(0);
    finish(3);
    expect(await first).toBe(3);

    sweep.mockRejectedValueOnce(new Error('database down'));
    expect(await service.tick()).toBe(0);
  });
});
