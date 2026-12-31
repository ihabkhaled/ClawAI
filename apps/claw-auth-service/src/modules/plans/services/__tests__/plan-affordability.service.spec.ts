import { describe, expect, it, vi } from 'vitest';

import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { PlanAffordabilityService } from '../plan-affordability.service';
import { type ModelTokenPrice } from '../../types/plan-affordability.types';
import { type PlanWithAccess } from '../../types/plans.types';

const astra: ModelTokenPrice = {
  provider: 'OPENAI',
  model: 'astra',
  costClass: 'ULTRA',
  inputPerMillionMicroUsd: 8_000_000,
  outputPerMillionMicroUsd: 40_000_000,
};
// Monthly price in cents; the plans keep 40% of it as model credit. Free has a $0.50 cost ceiling instead.
const PRICES: Record<string, number> = {
  starter: 700,
  plus: 1500,
  pro: 3000,
  team: 6000,
  top: 20_000,
};
const onSale = Object.entries(PRICES).map(([planId, amountMinor]) => ({
  planId,
  amountMinor,
  monthlyBaseMinor: amountMinor,
  creditPercentBps: 4_000,
}));
const planOf = (id: string, extra = {}): PlanWithAccess =>
  ({
    id,
    paygCreditPercentBps: 0,
    monthlyProviderCostCeilingMicroUsd: id === 'free' ? 500_000n : null,
    affordabilityShow: [],
    affordabilityHide: [],
    ...extra,
  }) as unknown as PlanWithAccess;

function build(prices: ModelTokenPrice[] | null, enabled = true): PlanAffordabilityService {
  const on = authSettingsRegistry.settings.planModelAffordabilityEnabled;
  return new PlanAffordabilityService(
    {
      get: (setting: { key: string; default: unknown }) =>
        setting.key === on.key ? enabled : setting.default,
    } as never,
    { list: () => Promise.resolve(prices) } as never,
    { listOnSaleMonthly: () => Promise.resolve(onSale) } as never,
    {} as never,
    {
      getPolicy: () => Promise.resolve({ OPENAI: true, XAI: false }),
    } as never,
  );
}
const isHidden = async (planId: string, bought: bigint): Promise<boolean> =>
  (
    await build([astra]).accessFor(planOf(planId), () => Promise.resolve(bought))
  ).hiddenModels.includes('OPENAI/astra');

describe('PlanAffordabilityService.accessFor', () => {
  // The model costs $16 per million; each plan needs the rest from bought credit.
  it.each([
    ['free', 15_500_000n],
    ['starter', 13_200_000n],
    ['plus', 10_000_000n],
    ['pro', 4_000_000n],
  ])('%s: hidden, then shown by enough bought credit, then hidden again', async (id, needed) => {
    expect(await isHidden(id, 0n)).toBe(true);
    expect(await isHidden(id, needed - 1n)).toBe(true);
    expect(await isHidden(id, needed)).toBe(false);
    expect(await isHidden(id, 40_000_000n)).toBe(false);
    expect(await isHidden(id, needed - 1n)).toBe(true);
  });

  it.each(['team', 'top'])('%s: affords it with no bought credit', async (id) => {
    expect(await isHidden(id, 0n)).toBe(false);
  });

  it('opens no model of a provider that never charges bought credit', async () => {
    const prices = ['OPENAI', 'XAI', 'OLLAMA_CLOUD', 'LLAMACPP'].map((provider) => ({
      ...astra,
      provider,
    }));
    const plan = planOf('starter', {
      modelAccessMode: 'ALLOW_COST_CLASSES',
      allowedCostClasses: ['STANDARD'],
    });
    const access = await build(prices).accessFor(plan, () => Promise.resolve(10n ** 12n));
    expect(access.creditUnlockedModels.every((key) => key.includes('OPENAI/astra'))).toBe(true);
    expect(access.creditUnlockedModels).toContain('OPENAI/astra');
  });

  it('keeps a model an administrator forced off hidden with any credit', async () => {
    const plan = planOf('starter', { affordabilityHide: ['OPENAI/astra'] });
    const access = await build([astra]).accessFor(plan, () => Promise.resolve(10n ** 12n));
    expect(access.hiddenModels).toContain('OPENAI/astra');
  });

  it('hides every model when the price list cannot be read, unless prices decide nothing', async () => {
    const service = build(null);
    const bought = (): Promise<bigint> => Promise.resolve(40_000_000n);
    expect(await service.accessFor(planOf('starter'), bought)).toEqual({
      hiddenModels: ['*'],
      creditUnlockedModels: [],
    });
    expect(await service.accessFor(planOf('top'), bought)).toEqual({
      hiddenModels: [],
      creditUnlockedModels: [],
    });
  });

  it('opens a class the plan leaves out, on a cost-class plan only', async () => {
    const classes = { modelAccessMode: 'ALLOW_COST_CLASSES', allowedCostClasses: ['CHEAP'] };
    const opened = async (extra: object, bought: bigint): Promise<string[]> =>
      (await build([astra]).accessFor(planOf('starter', extra), () => Promise.resolve(bought)))
        .creditUnlockedModels;
    expect(await opened(classes, 13_200_000n)).toEqual([]);
    expect(await opened(classes, 15_999_999n)).toEqual([]);
    expect(await opened(classes, 16_000_000n)).toContain('OPENAI/astra');
    expect(await opened(classes, 40_000_000n)).toContain('OPENAI/astra');
    // An allow-list is never widened: the key only says the listed model is open because of bought credit.
    const listed = { ...classes, modelAccessMode: 'ALLOW_LIST' };
    expect(await opened(listed, 13_199_999n)).toEqual([]);
    expect(await opened(listed, 40_000_000n)).toContain('OPENAI/astra');
  });

  it('keeps a model outside the classes shut after a tiny top-up, though the plan credit covers it', async () => {
    const plan = planOf('team', {
      modelAccessMode: 'ALLOW_COST_CLASSES',
      allowedCostClasses: ['CHEAP'],
    });
    const opened = async (bought: bigint): Promise<string[]> =>
      (await build([astra]).accessFor(plan, () => Promise.resolve(bought))).creditUnlockedModels;
    expect(await opened(1n)).toEqual([]);
    expect(await opened(16_000_000n)).toContain('OPENAI/astra');
  });

  it('marks a model the classes include but only bought credit affords, so AUTO skips it', async () => {
    const plan = planOf('pro', {
      modelAccessMode: 'ALLOW_COST_CLASSES',
      allowedCostClasses: ['STANDARD', 'ULTRA'],
    });
    const access = await build([astra]).accessFor(plan, () => Promise.resolve(4_000_000n));
    expect(access.hiddenModels).toEqual([]);
    expect(access.creditUnlockedModels).toContain('OPENAI/astra');
    expect(access.creditUnlockedModels).toContain('IMAGE_OPENAI/astra');
  });

  it('never shows a model again through credit its provider would not charge', async () => {
    const free = [{ ...astra, provider: 'XAI' }];
    const access = await build(free).accessFor(planOf('pro'), () => Promise.resolve(10n ** 12n));
    expect(access.hiddenModels).toContain('XAI/astra');
    expect(access.creditUnlockedModels).toEqual([]);
  });

  it('reads no wallet and hides nothing while the rule is off', async () => {
    const bought = vi.fn();
    expect(await build(null, false).accessFor(planOf('starter'), bought)).toEqual({
      hiddenModels: [],
      creditUnlockedModels: [],
    });
    expect(bought).not.toHaveBeenCalled();
  });
});
