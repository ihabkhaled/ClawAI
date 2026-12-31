import { type EntitlementsAdapter } from '@claw/shared-entitlements';
import { describe, expect, it, vi } from 'vitest';

import { ImagePlanGateManager } from '../image-plan-gate.manager';

// A generation is held at the credit reserve, so bought credit may carry an ended trial. A bare trial check is not.
describe('ImagePlanGateManager and bought credit', () => {
  const build = () => {
    const getEntitlements = vi.fn().mockRejectedValue(new Error('down'));
    const gate = new ImagePlanGateManager(
      { getEntitlements } as unknown as EntitlementsAdapter,
      { getCostClass: vi.fn() } as never,
    );
    return { gate, getEntitlements };
  };

  it.each(['assertCanGenerate', 'assertCanFilm'] as const)('%s says credit pays', async (name) => {
    const { gate, getEntitlements } = build();

    await expect(gate[name]('u1')).rejects.toThrow();

    expect(getEntitlements).toHaveBeenCalledWith('u1', { creditPays: true });
  });

  it('assertTrialLive stays strict', async () => {
    const { gate, getEntitlements } = build();

    await expect(gate.assertTrialLive('u1')).rejects.toThrow();

    expect(getEntitlements).toHaveBeenCalledWith('u1', {});
  });
});
