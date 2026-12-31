import { IS_PUBLIC_KEY } from '../../../../app/decorators/public.decorator';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { PricingStageService } from '../../services/pricing-stage.service';
import { PricingStageController } from '../pricing-stage.controller';

type Options = {
  on?: boolean;
  good?: number;
  full?: number;
  delivered?: number;
  cutover?: unknown;
  videoPrice?: number;
  phase?: string;
};

function build(options: Options = {}): {
  controller: PricingStageController;
  find: ReturnType<typeof vi.fn>;
} {
  const { settings } = authSettingsRegistry;
  const values = new Map<string, unknown>([
    [settings.pricingStageNoticeEnabled.key, options.on ?? true],
    [settings.deepResearchOptionRefundThresholdBps.key, options.good ?? 3_000],
    [settings.deepResearchOptionFullPriceBps.key, options.full ?? 5_000],
    [settings.deepResearchSuccessCoverageBps.key, options.delivered ?? 3_000],
    [settings.deepResearchBudgetMinMicroUsd.key, 1_000_000],
    [settings.deepResearchBudgetMaxMicroUsd.key, 20_000_000],
    [settings.deepResearchOptionVideoPriceMicroUsd.key, options.videoPrice ?? 0],
    [settings.deepResearchOptionLanguagesPriceMicroUsd.key, 0],
    [settings.deepResearchOptionExhaustivePriceMicroUsd.key, 0],
    [settings.deepResearchOptionSecondReviewPriceMicroUsd.key, 0],
    [settings.deepResearchPricePhase.key, options.phase ?? 'TRIAL'],
  ]);
  const tunables = { get: vi.fn((definition: { key: string }) => values.get(definition.key)) };
  const find = vi.fn().mockResolvedValue(options.cutover ?? null);
  return {
    controller: new PricingStageController(
      new PricingStageService(tunables as never, { find } as never),
    ),
    find,
  };
}

describe('PricingStageController', () => {
  it('says no Deep research rule before the price rule is switched', async () => {
    const { controller, find } = build();

    await expect(controller.read()).resolves.toStrictEqual({
      notice: true,
      deepResearchRule: null,
    });
    expect(find).toHaveBeenCalledWith('deep_research.price_policy_cutover_at');
  });

  it('answers the shares an administrator set, and nothing else about money', async () => {
    const { controller } = build({
      cutover: { value: '' },
      good: 2_000,
      full: 8_000,
      delivered: 4_000,
    });

    await expect(controller.read()).resolves.toStrictEqual({
      notice: true,
      deepResearchRule: {
        goodResultBps: 2_000,
        fullPriceBps: 8_000,
        deliveredBps: 4_000,
        limitMinMicroUsd: 1_000_000,
        limitMaxMicroUsd: 20_000_000,
        optionsPriced: false,
        trialPrices: true,
      },
    });
  });

  it('says when an option is priced and when the trial phase is over', async () => {
    const { controller } = build({ cutover: { value: '' }, videoPrice: 500_000, phase: 'FINAL' });

    const view = await controller.read();

    expect(view.deepResearchRule).toMatchObject({ optionsPriced: true, trialPrices: false });
  });

  it('keeps the notice answer when the switch time cannot be read', async () => {
    const { controller, find } = build({ on: false });
    find.mockRejectedValue(new Error('down'));

    await expect(controller.read()).resolves.toStrictEqual({
      notice: false,
      deepResearchRule: null,
    });
  });

  it('is public and keeps the usual rate limit', () => {
    const handler = PricingStageController.prototype.read;

    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    const skipped = [PricingStageController, handler].flatMap((target) =>
      Reflect.getMetadataKeys(target).filter((key) => String(key).startsWith('THROTTLER:SKIP')),
    );
    expect(skipped).toEqual([]);
  });
});
