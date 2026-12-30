import { type Mock, vi } from 'vitest';
import { type ModelCostRepository } from '../repositories/model-cost.repository';
import { ModelCostService } from '../services/model-cost.service';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';

// Gemini through OpenRouter. OpenRouter's model list gives one `prompt` and one
// `completion` price per model; routing sync turns them into the price book.
// Rates below are the ones https://openrouter.ai/api/v1/models listed on
// 2026-11-30.

// The registry default of routing.syncedPriceMaxChangeFactor: what the old constant was.
const MAX_CHANGE_FACTOR = routingSettingsRegistry.settings.syncedPriceMaxChangeFactor.default;

const listed = (modelKey: string, input: number, output: number) => ({
  provider: 'OPENROUTER',
  modelKey,
  inputPerMillionMicroUsd: input,
  outputPerMillionMicroUsd: output,
  cachedInputPerMillionMicroUsd: undefined,
});

describe('a price synced from OpenRouter', () => {
  let repository: { findActive: Mock; publish: Mock; touchVerified: Mock };
  let service: ModelCostService;

  beforeEach(() => {
    repository = {
      findActive: vi.fn().mockResolvedValue(null),
      publish: vi.fn().mockResolvedValue({ version: 1 }),
      touchVerified: vi.fn(),
    };
    service = new ModelCostService(repository as unknown as ModelCostRepository);
  });

  // The plan gate reads the class. A first price that is always STANDARD hands a
  // dear model to every plan that allows STANDARD but not PREMIUM or ULTRA.
  it.each([
    ['google/gemini-4-neon', 3_000_000, 15_000_000, 'PREMIUM'],
    ['google/gemini-4-neon', 6_000_000, 3_000_000, 'PREMIUM'],
    ['vendor/very-dear-model', 15_000_000, 75_000_000, 'ULTRA'],
    ['vendor/at-the-ultra-line', 1_000_000, 40_000_000, 'ULTRA'],
  ])(
    'classes the first price of %s (%i in, %i out) as %s',
    async (modelKey, input, output, expected) => {
      await service.applyPublishedPrices(listed(modelKey, input, output), MAX_CHANGE_FACTOR);

      expect(repository.publish).toHaveBeenCalledWith(
        expect.objectContaining({ costClass: expected }),
        null,
        expect.anything(),
      );
    },
  );

  // The class follows the price downwards too (owner, 2026-12-30): a cheap model is not held at STANDARD.
  it.each([
    ['google/gemini-3.5-flash-lite', 300_000, 2_500_000, 'STANDARD'],
    ['vendor/tiny', 10_000, 20_000, 'CHEAP'],
    ['vendor/just-under-a-dollar', 100_000, 999_999, 'CHEAP'],
    ['vendor/just-under-premium', 1_000_000, 5_999_999, 'STANDARD'],
  ])(
    'classes the first price of the cheaper %s as its price says',
    async (modelKey, input, output, expected) => {
      await service.applyPublishedPrices(listed(modelKey, input, output), MAX_CHANGE_FACTOR);

      expect(repository.publish).toHaveBeenCalledWith(
        expect.objectContaining({ costClass: expected }),
        null,
        expect.anything(),
      );
    },
  );

  // The list's `completion` is the TEXT output price. These models bill their
  // media output apart (`image_output` $30 to $120 per million against a
  // $1.5 to $12 completion), so a token price from the list under-charges.
  it.each([
    ['google/gemini-nano-banana-2.1', 1_500_000, 7_500_000],
    ['google/gemini-3-pro-image', 2_000_000, 12_000_000],
    ['google/gemini-3.1-flash-image-preview', 500_000, 3_000_000],
    ['google/gemini-2.5-flash-image', 300_000, 2_500_000],
    ['google/gemini-omni-1.1-flash', 1_500_000, 9_000_000],
  ])(
    'does not price the media model %s from its text token price',
    async (modelKey, input, output) => {
      const outcome = await service.applyPublishedPrices(
        listed(modelKey, input, output),
        MAX_CHANGE_FACTOR,
      );

      expect(outcome).toEqual({ applied: false, reason: 'NOT_A_TOKEN_MODEL' });
      expect(repository.publish).not.toHaveBeenCalled();
    },
  );

  it.each([
    'google/gemini-2.5-flash',
    'google/gemini-3.1-pro-preview-customtools',
    'google/gemini-3.8-flash:batch',
    '~google/gemini-flash-latest',
  ])('still prices the chat model %s', async (modelKey) => {
    const outcome = await service.applyPublishedPrices(
      listed(modelKey, 750_000, 3_750_000),
      MAX_CHANGE_FACTOR,
    );

    expect(outcome).toEqual({ applied: true, version: 1 });
  });

  // The wrong provider's rate: an OpenRouter Gemini model nobody priced must be
  // refused, never charged at a direct GEMINI row.
  it('never prices an unpriced OpenRouter Gemini id from the direct GEMINI price book', async () => {
    const findMostExpensiveForProvider = vi.fn();
    const priced = new ModelCostService({
      findActive: vi.fn(async (provider: string) => {
        return provider === 'GEMINI' ? { provider } : null;
      }),
      findMostExpensiveForProvider,
    } as unknown as ModelCostRepository);
    const config = await import('../../../app/config/app.config');
    const spy = vi.spyOn(config.AppConfig, 'get').mockReturnValue({
      PAYG_FALLBACK_PRICING_ENABLED: true,
    } as unknown as ReturnType<typeof config.AppConfig.get>);

    const snapshot = await priced.getSnapshot('OPENROUTER', 'google/gemini-9-unlisted');

    expect(snapshot).toMatchObject({ isPriced: false, isFallbackRate: false, version: 0 });
    expect(findMostExpensiveForProvider).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
