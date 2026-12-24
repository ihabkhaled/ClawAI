import { type Mock, vi } from 'vitest';
import { ModelCostClass } from '@claw/shared-types';

import {
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { type ModelRateClient } from '../../clients/model-rate.client';
import { type PaygRateSnapshot } from '../../types/credit.types';
import { CreditMediaQuoteService } from '../credit-media-quote.service';

function snapshot(
  overrides: Partial<PaygRateSnapshot['rates']> = {},
  priced = true,
): PaygRateSnapshot {
  return {
    rates: {
      provider: 'GEMINI',
      model: 'm',
      version: 1,
      currency: 'USD',
      inputPerMillionMicroUsd: null,
      outputPerMillionMicroUsd: null,
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      imagePerUnitMicroUsd: null,
      audioPerUnitMicroUsd: null,
      videoPerUnitMicroUsd: null,
      toolCallPerUnitMicroUsd: null,
      searchCallPerUnitMicroUsd: null,
      ttsPerCharacterMicroUsd: null,
      costClass: ModelCostClass.PREMIUM,
      isAdminOverride: false,
      effectiveFrom: '2026-12-24T00:00:00.000Z',
      lastVerifiedAt: null,
      source: 'SEED',
      ...overrides,
    },
    isPriced: priced,
    isLocalComputeFallback: false,
    isFallbackRate: false,
  };
}

const VIDEO = snapshot({ videoPerUnitMicroUsd: 69_504 });
const SONG = snapshot({ imagePerUnitMicroUsd: 100_000 });
const VOICE = snapshot({ ttsPerCharacterMicroUsd: 40 });
const RATES_BY_MODEL: Array<[string, ReturnType<typeof snapshot>]> = [
  ['omni', VIDEO],
  ['lyria-4', SONG],
];

describe('CreditMediaQuoteService', () => {
  let findRate: Mock;

  const build = async (marginBps?: number): Promise<CreditMediaQuoteService> => {
    const settings = createSettingsReader(() =>
      Promise.resolve(
        marginBps === undefined ? [] : [storedRow('auth.mediaMarginBps', String(marginBps))],
      ),
    );
    await settings.refresh();
    return new CreditMediaQuoteService({ findRate } as unknown as ModelRateClient, settings);
  };

  beforeEach(() => {
    findRate = vi.fn();
  });

  it('prices a video second and a song with the margin, and a voice without it', async () => {
    findRate.mockImplementation((_provider: string, model: string) =>
      Promise.resolve(RATES_BY_MODEL.find(([key]) => model.includes(key))?.[1] ?? VOICE),
    );
    const service = await build();

    const quote = await service.quote({
      items: [
        {
          provider: 'GEMINI',
          model: 'gemini-omni-1.2-flash@720p',
          imageUnits: 0,
          videoSeconds: 8,
          ttsCharacters: 0,
        },
        { provider: 'GEMINI', model: 'lyria-4', imageUnits: 1, videoSeconds: 0, ttsCharacters: 0 },
        {
          provider: 'OPENROUTER',
          model: 'elevenlabs/eleven-v4-turbo',
          imageUnits: 0,
          videoSeconds: 0,
          ttsCharacters: 1_000,
        },
      ],
    });

    expect(quote.items).toEqual([
      { status: 'PRICED', chargeMicroUsd: 667_239 },
      { status: 'PRICED', chargeMicroUsd: 120_000 },
      { status: 'PRICED', chargeMicroUsd: 40_000 },
    ]);
    expect(quote.totalMicroUsd).toBe(827_239);
    expect(quote.allPriced).toBe(true);
  });

  it('answers the same figure the settlement charges: vendor cost plus the margin, rounded up', async () => {
    findRate.mockResolvedValue(VIDEO);
    const service = await build(2000);

    const quote = await service.quote({
      items: [{ provider: 'GEMINI', model: 'x', imageUnits: 0, videoSeconds: 8, ttsCharacters: 0 }],
    });

    expect(quote.items[0]).toEqual({ status: 'PRICED', chargeMicroUsd: 667_239 });
  });

  it('follows the margin setting', async () => {
    findRate.mockResolvedValue(VIDEO);
    const service = await build(0);

    const quote = await service.quote({
      items: [{ provider: 'GEMINI', model: 'x', imageUnits: 0, videoSeconds: 8, ttsCharacters: 0 }],
    });

    expect(quote.items[0]).toEqual({ status: 'PRICED', chargeMicroUsd: 556_032 });
  });

  it('refuses an unpriced model or size instead of pricing it free', async () => {
    findRate
      .mockResolvedValueOnce(VIDEO)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(snapshot({}, false));
    const service = await build();

    const quote = await service.quote({
      items: [
        { provider: 'GEMINI', model: 'a', imageUnits: 0, videoSeconds: 8, ttsCharacters: 0 },
        { provider: 'GEMINI', model: 'b', imageUnits: 0, videoSeconds: 8, ttsCharacters: 0 },
        { provider: 'GEMINI', model: 'c', imageUnits: 0, videoSeconds: 8, ttsCharacters: 0 },
      ],
    });

    expect(quote.items.map((item) => item.status)).toEqual(['PRICED', 'UNPRICED', 'UNPRICED']);
    expect(quote.allPriced).toBe(false);
  });

  it('never leaks a vendor price or the margin in its answer', async () => {
    findRate.mockResolvedValue(VIDEO);
    const service = await build();

    const quote = await service.quote({
      items: [{ provider: 'GEMINI', model: 'x', imageUnits: 0, videoSeconds: 8, ttsCharacters: 0 }],
    });

    expect(JSON.stringify(quote)).not.toMatch(/556032|2000|margin|vendor/i);
  });
});
