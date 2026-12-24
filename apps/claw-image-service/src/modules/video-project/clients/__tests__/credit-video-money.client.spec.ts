import type { EntitlementsAdapter, PaygMediaQuoteItem, PaygMeter } from '@claw/shared-entitlements';
import { describe, expect, it, vi } from 'vitest';

import type { MediaSettingsService } from '../../../tunable-settings/services/media-settings.service';
import type { VideoUnits } from '../../types/video-ports.types';
import { CreditVideoMoneyClient } from '../credit-video-money.client';

function setUp(status: 'PRICED' | 'UNPRICED' = 'PRICED'): {
  client: CreditVideoMoneyClient;
  quoteMedia: ReturnType<typeof vi.fn>;
} {
  const quoteMedia = vi.fn(async (items: PaygMediaQuoteItem[]) => ({
    items: items.map(() => ({ status, chargeMicroUsd: 180_000 })),
    totalMicroUsd: items.length * 180_000,
    allPriced: status === 'PRICED',
  }));
  const client = new CreditVideoMoneyClient(
    { quoteMedia } as unknown as PaygMeter,
    {} as EntitlementsAdapter,
    {} as MediaSettingsService,
  );
  return { client, quoteMedia };
}

function filmed(provider: string, priceKey: string): VideoUnits {
  return {
    shots: [{ ref: 's1', provider, priceKey, seconds: 5 }],
    pictures: [],
    voice: null,
    music: null,
  } as unknown as VideoUnits;
}

describe('CreditVideoMoneyClient.quote', () => {
  // 2026-12-24, live: every filmed project was refused as unpriced, because VIDEO_GROK has no price rows.
  it.each([
    ['VIDEO_GROK', 'grok-imagine-video-1.5-lite@720p', 'GROK'],
    ['VIDEO_GEMINI', 'gemini-omni-1.2-flash@720p', 'GEMINI'],
  ])('asks the price of a %s scene under its connector', async (adapter, model, connector) => {
    const { client, quoteMedia } = setUp();

    const quote = await client.quote({ userId: 'u', units: filmed(adapter, model) });

    expect(quoteMedia).toHaveBeenCalledWith([{ provider: connector, model, videoSeconds: 5 }]);
    expect(quote).toEqual({
      ok: true,
      priceMicroUsd: 180_000,
      lines: [{ ref: 's1', chargeMicroUsd: 180_000 }],
    });
  });

  it('refuses a scene whose model has no price, naming the scene', async () => {
    const { client } = setUp('UNPRICED');

    expect(await client.quote({ userId: 'u', units: filmed('VIDEO_GROK', 'x') })).toEqual({
      ok: false,
      code: 'UNPRICED',
      ref: 's1',
    });
  });
});
